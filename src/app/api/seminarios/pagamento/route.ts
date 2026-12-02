import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { rateLimit } from '@/lib/rate-limit';
import { calculateAsaasSplit } from '@/lib/payment-utils';
import { resolveSeminarioAsaasConfig, type SeminarioAsaasConfig } from '@/lib/seminarios/asaas-config';
import { getSeminarioFee } from '@/lib/seminarios/fee';
import { exigeSexo, normalizeSexo, pickIngresso } from '@/lib/seminarios/pricing';
import { SEMINARIO_TIMEZONE } from '@/lib/seminarios/urls';
import type { Ingresso } from '@/lib/seminarios/types';

/**
 * Pagamento de inscrição em SEMINÁRIO (PIX via Asaas).
 * Rota independente da de campeonatos. O valor SEMPRE vem do ingresso gravado no
 * banco (escolhido pelo sexo do perfil) — nunca do corpo da requisição.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOLD_MINUTES = 24 * 60;

const MOTIVOS: Record<string, { status: number; error: string }> = {
    encerrado: { status: 400, error: 'As inscrições deste seminário estão encerradas.' },
    evento_passado: { status: 400, error: 'Este seminário já aconteceu.' },
    prazo_encerrado: { status: 400, error: 'O prazo de inscrição deste seminário terminou.' },
    ingresso_invalido: { status: 400, error: 'Ingresso indisponível. Atualize a página e tente novamente.' },
    ja_inscrito: { status: 409, error: 'Você já possui uma inscrição neste seminário.' },
    sem_vagas: { status: 409, error: 'As vagas para o seu ingresso estão esgotadas.' },
};

function log(event: string, data: Record<string, unknown>, level: 'info' | 'warn' | 'error' = 'info') {
    const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
}

/** Data de amanhã (YYYY-MM-DD) no fuso de Mato Grosso, vencimento da cobrança. */
function dueDateTomorrow(): string {
    const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: SEMINARIO_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(amanha);
}

async function asaasFetch(config: SeminarioAsaasConfig, path: string, init: RequestInit = {}) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 10000);
    try {
        return await fetch(`${config.baseUrl}${path}`, {
            ...init,
            headers: { 'Content-Type': 'application/json', access_token: config.apiKey, ...(init.headers ?? {}) },
            signal: abort.signal,
        });
    } finally {
        clearTimeout(timer);
    }
}

async function criarClienteAsaas(
    config: SeminarioAsaasConfig,
    dados: { name: string; email?: string | null; cpfCnpj: string }
): Promise<{ id: string | null; erro?: unknown }> {
    const tentar = async (comEmail: boolean) => {
        const payload: Record<string, unknown> = { name: dados.name, cpfCnpj: dados.cpfCnpj };
        if (comEmail && dados.email) payload.email = dados.email;
        const res = await asaasFetch(config, '/v3/customers', { method: 'POST', body: JSON.stringify(payload) });
        const json = await res.json();
        return { ok: res.ok && !!json.id, json };
    };

    const primeira = await tentar(true);
    if (primeira.ok) return { id: primeira.json.id };

    // O e-mail é opcional no Asaas: se só ele foi recusado, tenta de novo sem e-mail.
    const soEmailInvalido =
        Array.isArray(primeira.json?.errors) &&
        primeira.json.errors.length > 0 &&
        primeira.json.errors.every((e: any) => e.code === 'invalid_email');
    if (soEmailInvalido) {
        const segunda = await tentar(false);
        if (segunda.ok) return { id: segunda.json.id };
        return { id: null, erro: segunda.json };
    }
    return { id: null, erro: primeira.json };
}

function respostaPix(pg: any, value: number) {
    return NextResponse.json({
        payment_id: pg.id,
        status: 'PENDING',
        value,
        pix_qr_code: pg.pix_qr_code ?? null,
        pix_payload: pg.pix_payload ?? null,
        pix_expiration: pg.pix_expiration ?? null,
    });
}

export async function POST(request: NextRequest) {
    try {
        // 1. Autenticação + limite de tentativas
        const supabase = await createClient();
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });

        if (!rateLimit(`seminario-pay:${user.id}`, 5, 5 * 60 * 1000)) {
            return NextResponse.json({ error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' }, { status: 429 });
        }

        const body = await request.json().catch(() => null);
        const seminarioId = body?.seminario_id;
        if (typeof seminarioId !== 'string' || !UUID_RE.test(seminarioId)) {
            return NextResponse.json({ error: 'Dados inválidos.' }, { status: 400 });
        }

        const admin = createAdminClient();

        // 2. Perfil do participante (só atletas)
        const { data: profile } = await admin
            .from('profiles')
            .select('id, role, full_name, cpf, sexo, asaas_customer_id, asaas_customer_id_platform')
            .eq('id', user.id)
            .single();

        if (!profile) return NextResponse.json({ error: 'Perfil não encontrado.' }, { status: 404 });
        if (profile.role !== 'atleta') {
            return NextResponse.json({ error: 'Apenas contas de participante (atleta) podem se inscrever em seminários.' }, { status: 403 });
        }
        const cpf = (profile.cpf ?? '').replace(/\D/g, '');
        if (cpf.length !== 11) {
            return NextResponse.json({ error: 'CPF não encontrado no seu perfil. Atualize seu cadastro antes de pagar.' }, { status: 400 });
        }

        // 3. Seminário + ingressos (preço vem do banco)
        const { data: seminario } = await admin
            .from('seminarios')
            .select('id, title, tenant_id, status, inscricoes_encerradas')
            .eq('id', seminarioId)
            .maybeSingle();
        if (!seminario || seminario.status !== 'publicado') {
            return NextResponse.json({ error: 'Seminário não encontrado.' }, { status: 404 });
        }

        const { data: ingressosRaw } = await admin
            .from('seminario_ingressos')
            .select('id, seminario_id, nome, sexo, price, vagas, ativo')
            .eq('seminario_id', seminarioId)
            .eq('ativo', true);
        const ingressos = (ingressosRaw ?? []).map((i) => ({ ...i, price: Number(i.price) })) as Ingresso[];

        const sexo = normalizeSexo(profile.sexo);
        const ingresso = pickIngresso(ingressos, sexo);
        if (!ingresso) {
            return NextResponse.json({
                error: !sexo && exigeSexo(ingressos)
                    ? 'Informe o seu sexo no perfil para escolhermos o ingresso correto.'
                    : 'Não há ingresso disponível para o seu perfil neste seminário.',
            }, { status: 400 });
        }

        // 4. Já existe inscrição? (idempotência: reabre o PIX em vez de duplicar)
        const { data: existente } = await admin
            .from('seminario_inscricoes')
            .select('id, status, expires_at, payment_id, price')
            .eq('seminario_id', seminarioId)
            .eq('athlete_id', user.id)
            .in('status', ['pago', 'aguardando_pagamento'])
            .maybeSingle();

        if (existente?.status === 'pago') {
            return NextResponse.json({ error: 'Você já está inscrito neste seminário.', status: 'pago' }, { status: 409 });
        }
        if (existente?.status === 'aguardando_pagamento') {
            const viva = !existente.expires_at || new Date(existente.expires_at).getTime() > Date.now();
            if (viva && existente.payment_id) {
                const { data: pgExistente } = await admin
                    .from('seminario_pagamentos')
                    .select('id, status, pix_qr_code, pix_payload, pix_expiration')
                    .eq('id', existente.payment_id)
                    .maybeSingle();
                if (pgExistente?.status === 'PENDING' && pgExistente.pix_payload) {
                    return respostaPix(pgExistente, Number(existente.price));
                }
            }
            // reserva sem PIX utilizável (falha anterior ou vencida): libera e refaz
            await admin.from('seminario_inscricoes')
                .update({ status: 'cancelado', updated_at: new Date().toISOString() })
                .eq('id', existente.id);
        }

        // 5. Reserva atômica da vaga (limites por ingresso e total)
        const { data: reserva, error: reservaErr } = await admin.rpc('reservar_vaga_seminario', {
            p_seminario: seminarioId,
            p_ingresso: ingresso.id,
            p_athlete: user.id,
            p_hold_minutes: HOLD_MINUTES,
        });
        if (reservaErr || !reserva) {
            log('SEMINARIO_RESERVA_ERROR', { user_id: user.id, seminario_id: seminarioId, error: reservaErr?.message }, 'error');
            return NextResponse.json({ error: 'Erro ao reservar sua vaga. Tente novamente.' }, { status: 500 });
        }
        if (!reserva.ok) {
            const m = MOTIVOS[reserva.motivo as string] ?? { status: 400, error: 'Não foi possível reservar sua vaga.' };
            return NextResponse.json({ error: m.error, motivo: reserva.motivo }, { status: m.status });
        }

        const inscricaoId: string = reserva.inscricao_id;
        const price = Number(reserva.price);

        const liberarVaga = async () => {
            await admin.from('seminario_inscricoes')
                .update({ status: 'cancelado', updated_at: new Date().toISOString() })
                .eq('id', inscricaoId);
        };
        const registrarFalha = async (error_type: string, error_details: unknown, asaasCustomerId?: string | null) => {
            try {
                await admin.from('seminario_pagamentos').insert({
                    seminario_id: seminarioId,
                    tenant_id_organizer: seminario.tenant_id,
                    payer_id: user.id,
                    qtd_inscricoes: 1,
                    total: price,
                    asaas_customer_id: asaasCustomerId ?? null,
                    status: 'FAILED',
                    error_type,
                    error_details: error_details as any,
                });
            } catch { /* não afeta o fluxo */ }
        };

        // 6. Configuração do Asaas (chave da academia ou da plataforma)
        const config = await resolveSeminarioAsaasConfig(seminario.tenant_id);
        if (!config) {
            await liberarVaga();
            return NextResponse.json({ error: 'Asaas não configurado.' }, { status: 500 });
        }

        // 7. Taxa da plataforma + conta de repasse (split) quando usa a chave da plataforma
        const { fee, source: feeSource } = await getSeminarioFee(seminarioId);
        let organizerWalletId: string | null = null;
        if (!config.isOwnAccount) {
            if (fee > price) {
                await liberarVaga();
                return NextResponse.json({ error: 'Taxa da plataforma excede o valor do ingresso.' }, { status: 400 });
            }
            const { data: sub } = await admin
                .from('asaas_subaccounts')
                .select('wallet_id, status')
                .eq('tenant_id', seminario.tenant_id)
                .single();
            if (!sub || sub.status !== 'APPROVED') {
                await liberarVaga();
                return NextResponse.json({ error: 'A academia organizadora não possui conta Asaas aprovada.' }, { status: 400 });
            }
            organizerWalletId = sub.wallet_id;
        }

        // 8. Cliente Asaas + cobrança PIX (1 nova tentativa se o cliente salvo for inválido)
        const campoCliente = config.isOwnAccount ? 'asaas_customer_id' : 'asaas_customer_id_platform';
        let customerId: string | null = config.isOwnAccount
            ? profile.asaas_customer_id
            : profile.asaas_customer_id_platform;

        let paymentData: any = null;
        let paymentOk = false;

        for (let tentativa = 1; tentativa <= 2 && !paymentOk; tentativa++) {
            if (!customerId) {
                const cliente = await criarClienteAsaas(config, {
                    name: profile.full_name || 'Participante COMPETIR',
                    email: user.email,
                    cpfCnpj: cpf,
                });
                if (!cliente.id) {
                    log('SEMINARIO_CUSTOMER_ERROR', { user_id: user.id, seminario_id: seminarioId, details: cliente.erro }, 'error');
                    await liberarVaga();
                    await registrarFalha('customer_creation', cliente.erro);
                    return NextResponse.json({ error: 'Erro ao criar cliente no Asaas.' }, { status: 500 });
                }
                customerId = cliente.id;
                await admin.from('profiles').update({ [campoCliente]: customerId }).eq('id', user.id);
            }

            const payload: Record<string, unknown> = {
                customer: customerId,
                billingType: 'PIX',
                value: parseFloat(price.toFixed(2)),
                description: `Inscrição Seminário - ${seminario.title}`.slice(0, 500),
                dueDate: dueDateTomorrow(),
            };
            const split = calculateAsaasSplit(price, fee, organizerWalletId);
            if (split) payload.split = split;

            const res = await asaasFetch(config, '/v3/payments', { method: 'POST', body: JSON.stringify(payload) });
            paymentData = await res.json();
            paymentOk = res.ok && !!paymentData?.id;
            if (paymentOk) break;

            const clienteInvalido = paymentData?.errors?.some((e: any) =>
                e.code === 'invalid_customer' ||
                e.description?.includes('Customer inválido') ||
                e.description?.includes('não encontrado'));
            if (clienteInvalido && tentativa === 1) {
                await admin.from('profiles').update({ [campoCliente]: null }).eq('id', user.id);
                customerId = null;
                continue;
            }
            break;
        }

        if (!paymentOk) {
            log('SEMINARIO_PAYMENT_ERROR', { user_id: user.id, seminario_id: seminarioId, details: paymentData }, 'error');
            await liberarVaga();
            await registrarFalha('payment_creation', paymentData, customerId);
            return NextResponse.json({ error: 'Erro ao criar cobrança no Asaas.' }, { status: 500 });
        }

        // 9. QR Code PIX
        let pix_qr_code: string | null = null;
        let pix_payload: string | null = null;
        let pix_expiration: string | null = null;
        const qrRes = await asaasFetch(config, `/v3/payments/${paymentData.id}/pixQrCode`);
        if (qrRes.ok) {
            const qr = await qrRes.json();
            pix_qr_code = qr.encodedImage || null;
            pix_payload = qr.payload || null;
            pix_expiration = qr.expirationDate || null;
        }

        // 10. Grava o pagamento e vincula à inscrição
        const { data: pagamento, error: pgErr } = await admin
            .from('seminario_pagamentos')
            .insert({
                seminario_id: seminarioId,
                tenant_id_organizer: seminario.tenant_id,
                payer_id: user.id,
                qtd_inscricoes: 1,
                total: price,
                fee_unit_snapshot: fee,
                fee_source: feeSource,
                asaas_payment_id: paymentData.id,
                asaas_customer_id: customerId,
                pix_qr_code,
                pix_payload,
                pix_expiration,
                status: 'PENDING',
            })
            .select('id, pix_qr_code, pix_payload, pix_expiration')
            .single();

        if (pgErr || !pagamento) {
            log('SEMINARIO_PAYMENT_SAVE_ERROR', { user_id: user.id, asaas_payment_id: paymentData.id, error: pgErr?.message }, 'error');
            // evita cobrança órfã no Asaas
            await asaasFetch(config, `/v3/payments/${paymentData.id}`, { method: 'DELETE' }).catch(() => null);
            await liberarVaga();
            return NextResponse.json({ error: 'Erro ao salvar o pagamento. Tente novamente.' }, { status: 500 });
        }

        await admin.from('seminario_inscricoes')
            .update({ payment_id: pagamento.id, updated_at: new Date().toISOString() })
            .eq('id', inscricaoId);

        log('SEMINARIO_PAYMENT_CREATED', {
            user_id: user.id, seminario_id: seminarioId, payment_id: pagamento.id,
            asaas_payment_id: paymentData.id, total: price, fee,
        });

        return respostaPix(pagamento, price);
    } catch (error) {
        console.error('[seminarios/pagamento] erro inesperado:', error);
        return NextResponse.json({ error: 'Erro interno. Tente novamente.' }, { status: 500 });
    }
}
