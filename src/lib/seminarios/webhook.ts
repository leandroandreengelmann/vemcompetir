import { createAdminClient } from '@/lib/supabase/admin';
import { consumeTokens, refundTokens } from '@/lib/token-utils';
import { resolveSeminarioAsaasConfig } from './asaas-config';

type Level = 'info' | 'warn' | 'error';

/** Log estruturado no mesmo formato do auditLog (JSON em stdout), sem alterar aquele módulo. */
function seminarioLog(event: string, data: Record<string, unknown>, level: Level = 'info') {
    const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...data });
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
}

export interface SeminarioWebhookResult {
    /** false = esse pagamento não é de seminário (o webhook segue o fluxo normal). */
    handled: boolean;
    /** Quando handled=true: status HTTP a devolver ao Asaas. */
    httpStatus?: number;
    error?: string;
}

/**
 * Processa o aviso do Asaas para um pagamento de SEMINÁRIO.
 * O webhook de campeonatos chama isto apenas quando o pagamento NÃO existe em `payments`.
 * Sempre revalida o status direto na API do Asaas (não confia no corpo recebido).
 */
export async function processarWebhookSeminario(asaasPaymentId: string): Promise<SeminarioWebhookResult> {
    const admin = createAdminClient();

    const { data: pg } = await admin
        .from('seminario_pagamentos')
        .select('id, status, seminario_id, tenant_id_organizer, qtd_inscricoes, total')
        .eq('asaas_payment_id', asaasPaymentId)
        .maybeSingle();

    if (!pg) return { handled: false };

    const config = await resolveSeminarioAsaasConfig(pg.tenant_id_organizer);
    if (!config) {
        console.error('[webhook-seminario] Asaas config ausente para validação');
        return { handled: true, httpStatus: 500, error: 'System not configured' };
    }

    const verifyRes = await fetch(`${config.baseUrl}/v3/payments/${asaasPaymentId}`, {
        headers: { access_token: config.apiKey },
    });
    if (!verifyRes.ok) {
        console.error(`[webhook-seminario] validação falhou para ${asaasPaymentId}`);
        return { handled: true, httpStatus: 400, error: 'Verification failed' };
    }
    const verified: any = await verifyRes.json();
    const status: string | undefined = verified?.status;
    if (!status) return { handled: true, httpStatus: 400, error: 'Status verification failed' };

    const agora = new Date().toISOString();

    // Pagamento agendado: dinheiro ainda não caiu — não confirma a inscrição.
    if (status === 'CONFIRMED') {
        if (pg.status !== 'PAID') {
            await admin.from('seminario_pagamentos').update({ status: 'CONFIRMED', updated_at: agora }).eq('id', pg.id);
        }
        return { handled: true, httpStatus: 200 };
    }

    // Dinheiro recebido
    if (status === 'RECEIVED' || status === 'RECEIVED_IN_CASH') {
        if (pg.status === 'PAID') return { handled: true, httpStatus: 200 }; // idempotente

        const valor = Number(verified.value);
        const esperado = Number(pg.total);
        if (valor && esperado > 0 && Math.abs(valor - esperado) > 0.01) {
            seminarioLog('SEMINARIO_WEBHOOK_AMOUNT_MISMATCH',
                { payment_id: pg.id, asaas_payment_id: asaasPaymentId, expected: esperado, received: valor }, 'error');
            await admin.from('seminario_pagamentos').update({
                status: 'AMOUNT_MISMATCH',
                error_type: 'amount_mismatch',
                error_details: { expected: esperado, received: valor },
                updated_at: agora,
            }).eq('id', pg.id);
            return { handled: true, httpStatus: 200 };
        }

        const net = Number(verified.netValue);
        const feePix = valor && net ? parseFloat((valor - net).toFixed(2)) : null;

        await admin.from('seminario_pagamentos').update({
            status: 'PAID',
            ...(feePix !== null ? { fee_pix_snapshot: feePix } : {}),
            updated_at: agora,
        }).eq('id', pg.id);

        // Dinheiro recebido vence: confirma mesmo se a reserva já tivesse vencido.
        const { data: insc } = await admin
            .from('seminario_inscricoes')
            .update({ status: 'pago', expires_at: null, updated_at: agora })
            .eq('payment_id', pg.id)
            .select('id');

        if (!insc || insc.length === 0) {
            seminarioLog('SEMINARIO_WEBHOOK_CONFIRMED_ORPHAN',
                { payment_id: pg.id, asaas_payment_id: asaasPaymentId, reason: 'pagamento recebido sem inscrição vinculada — conferir manualmente' }, 'error');
        }

        const { data: sem } = await admin.from('seminarios').select('title').eq('id', pg.seminario_id).maybeSingle();
        const tokens = await consumeTokens(pg.tenant_id_organizer, pg.qtd_inscricoes, {
            // sem eventId: token_transactions.event_id aponta para a tabela de campeonatos
            notes: `Seminário "${sem?.title ?? pg.seminario_id}": ${pg.qtd_inscricoes} inscrição(ões) confirmada(s) via PIX`,
        });
        if (!tokens.success) {
            seminarioLog('SEMINARIO_TOKEN_CONSUME_FAILED', { payment_id: pg.id, error: tokens.error }, 'warn');
        }

        seminarioLog('SEMINARIO_WEBHOOK_CONFIRMED', { payment_id: pg.id, asaas_payment_id: asaasPaymentId, value: valor });
        return { handled: true, httpStatus: 200 };
    }

    if (status === 'PARTIALLY_RECEIVED') {
        seminarioLog('SEMINARIO_WEBHOOK_PARTIALLY_RECEIVED', { payment_id: pg.id, asaas_payment_id: asaasPaymentId }, 'warn');
        return { handled: true, httpStatus: 200 };
    }

    // Vencido / apagado / estornado: libera a vaga
    if (['OVERDUE', 'DELETED', 'REFUNDED'].includes(status)) {
        if (pg.status === 'EXPIRED' || pg.status === 'CANCELLED') return { handled: true, httpStatus: 200 };

        const reembolso = status === 'REFUNDED';
        await admin.from('seminario_pagamentos')
            .update({ status: reembolso ? 'CANCELLED' : 'EXPIRED', updated_at: agora })
            .eq('id', pg.id);
        await admin.from('seminario_inscricoes')
            .update({ status: reembolso ? 'cancelado' : 'expirado', updated_at: agora })
            .eq('payment_id', pg.id);

        if (pg.status === 'PAID') {
            await refundTokens(pg.tenant_id_organizer, pg.qtd_inscricoes, {
                notes: 'Estorno por reembolso de pagamento de seminário',
            });
        }
        seminarioLog('SEMINARIO_WEBHOOK_RELEASED', { payment_id: pg.id, asaas_status: status });
    }

    return { handled: true, httpStatus: 200 };
}
