'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { nomeDoIngresso, parseSeminarioForm } from '@/lib/seminarios/validation';

type ActionResult = { success: true; id?: string } | { error: string };

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Somente admin geral. Devolve o id do admin ou null. */
async function requireAdminId(): Promise<string | null> {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    return profile?.role === 'admin_geral' ? user.id : null;
}

function revalidar(id?: string) {
    revalidatePath('/admin/dashboard/seminarios');
    revalidatePath('/');
    if (id) revalidatePath(`/seminarios/${id}`);
}

async function enviarImagem(
    admin: ReturnType<typeof createAdminClient>,
    seminarioId: string,
    tenantId: string,
    file: File
): Promise<{ path?: string; error?: string }> {
    if (!IMAGE_TYPES.includes(file.type)) return { error: 'A imagem deve ser JPG, PNG ou WebP.' };
    if (file.size > MAX_IMAGE_BYTES) return { error: 'A imagem deve ter no máximo 5 MB.' };
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `tenant/${tenantId}/seminarios/${seminarioId}/capa_${Date.now()}.${ext}`;
    const { error } = await admin.storage.from('event-images').upload(path, file, { upsert: true, contentType: file.type });
    if (error) return { error: 'Não foi possível enviar a imagem.' };
    return { path };
}

export async function createSeminarioAction(formData: FormData): Promise<ActionResult> {
    const adminId = await requireAdminId();
    if (!adminId) return { error: 'Não autorizado.' };

    const parsed = parseSeminarioForm(formData);
    if (!parsed.ok) return { error: parsed.error };
    const { ingressos, ...dados } = parsed.value;

    const admin = createAdminClient();

    const { data: tenant } = await admin.from('tenants').select('id').eq('id', dados.tenant_id).maybeSingle();
    if (!tenant) return { error: 'Academia não encontrada.' };

    const { data: seminario, error } = await admin
        .from('seminarios')
        .insert({ ...dados, status: 'rascunho', created_by: adminId })
        .select('id')
        .single();
    if (error || !seminario) {
        console.error('[seminarios] erro ao criar:', error?.message);
        return { error: 'Erro ao criar o seminário.' };
    }

    const { error: ingErr } = await admin.from('seminario_ingressos').insert(
        ingressos.map((i) => ({
            seminario_id: seminario.id,
            nome: nomeDoIngresso(i.sexo),
            sexo: i.sexo,
            price: i.price,
            vagas: i.vagas,
            ativo: true,
        }))
    );
    if (ingErr) {
        console.error('[seminarios] erro ao criar ingressos:', ingErr.message);
        await admin.from('seminarios').delete().eq('id', seminario.id); // desfaz
        return { error: 'Erro ao salvar os ingressos.' };
    }

    const image = formData.get('image');
    let aviso: string | undefined;
    if (image instanceof File && image.size > 0) {
        const up = await enviarImagem(admin, seminario.id, dados.tenant_id, image);
        if (up.path) await admin.from('seminarios').update({ image_path: up.path }).eq('id', seminario.id);
        else aviso = up.error;
    }

    revalidar(seminario.id);
    // O seminário foi criado mesmo que a imagem falhe; o aviso orienta a reenviar na edição.
    return aviso ? { error: `Seminário criado, mas ${aviso.toLowerCase()} Envie a imagem na edição.` } : { success: true, id: seminario.id };
}

export async function updateSeminarioAction(formData: FormData): Promise<ActionResult> {
    if (!(await requireAdminId())) return { error: 'Não autorizado.' };

    const id = String(formData.get('id') ?? '');
    if (!id) return { error: 'Seminário inválido.' };

    const parsed = parseSeminarioForm(formData);
    if (!parsed.ok) return { error: parsed.error };
    const { ingressos, ...dados } = parsed.value;

    const admin = createAdminClient();
    const { data: atual } = await admin.from('seminarios').select('id, tenant_id, image_path').eq('id', id).maybeSingle();
    if (!atual) return { error: 'Seminário não encontrado.' };

    const update: Record<string, unknown> = { ...dados, updated_at: new Date().toISOString() };

    const image = formData.get('image');
    if (image instanceof File && image.size > 0) {
        const up = await enviarImagem(admin, id, dados.tenant_id, image);
        if (!up.path) return { error: up.error ?? 'Erro ao enviar a imagem.' };
        update.image_path = up.path;
    } else if (formData.get('remove_image') === '1') {
        update.image_path = null;
    }

    const { error } = await admin.from('seminarios').update(update).eq('id', id);
    if (error) {
        console.error('[seminarios] erro ao atualizar:', error.message);
        return { error: 'Erro ao salvar o seminário.' };
    }

    // Sincroniza ingressos: preço/vagas novos valem para reservas FUTURAS
    // (cada inscrição guarda o preço que o participante viu).
    const { data: existentes } = await admin.from('seminario_ingressos').select('id, sexo, ativo').eq('seminario_id', id);
    const ativosAtuais = (existentes ?? []).filter((e) => e.ativo);

    const chave = (s: 'M' | 'F' | null) => s ?? '*';
    const alvoPorChave = new Map(ingressos.map((i) => [chave(i.sexo), i]));

    for (const ex of ativosAtuais) {
        const alvo = alvoPorChave.get(chave(ex.sexo));
        if (alvo) {
            await admin.from('seminario_ingressos')
                .update({ price: alvo.price, vagas: alvo.vagas, nome: nomeDoIngresso(alvo.sexo) })
                .eq('id', ex.id);
            alvoPorChave.delete(chave(ex.sexo));
        } else {
            // removido: se já teve inscrição só desativa (preserva histórico), senão apaga
            const { count } = await admin.from('seminario_inscricoes')
                .select('id', { count: 'exact', head: true }).eq('ingresso_id', ex.id);
            if (count && count > 0) await admin.from('seminario_ingressos').update({ ativo: false }).eq('id', ex.id);
            else await admin.from('seminario_ingressos').delete().eq('id', ex.id);
        }
    }
    for (const novo of alvoPorChave.values()) {
        const { error: insErr } = await admin.from('seminario_ingressos').insert({
            seminario_id: id, nome: nomeDoIngresso(novo.sexo), sexo: novo.sexo,
            price: novo.price, vagas: novo.vagas, ativo: true,
        });
        if (insErr) {
            console.error('[seminarios] erro ao criar ingresso:', insErr.message);
            return { error: 'Seminário salvo, mas houve erro ao criar um ingresso. Confira os valores.' };
        }
    }

    revalidar(id);
    return { success: true, id };
}

export async function setSeminarioStatusAction(
    id: string,
    status: 'rascunho' | 'publicado' | 'encerrado'
): Promise<ActionResult> {
    if (!(await requireAdminId())) return { error: 'Não autorizado.' };
    if (!['rascunho', 'publicado', 'encerrado'].includes(status)) return { error: 'Status inválido.' };

    const admin = createAdminClient();
    if (status === 'publicado') {
        const { count } = await admin.from('seminario_ingressos')
            .select('id', { count: 'exact', head: true }).eq('seminario_id', id).eq('ativo', true);
        if (!count) return { error: 'Cadastre ao menos um ingresso antes de publicar.' };
    }
    const { error } = await admin.from('seminarios').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: 'Erro ao alterar o status.' };
    revalidar(id);
    return { success: true, id };
}

export async function setSeminarioInscricoesEncerradasAction(id: string, encerradas: boolean): Promise<ActionResult> {
    if (!(await requireAdminId())) return { error: 'Não autorizado.' };
    const admin = createAdminClient();
    const { error } = await admin.from('seminarios')
        .update({ inscricoes_encerradas: encerradas, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return { error: 'Erro ao alterar as inscrições.' };
    revalidar(id);
    return { success: true, id };
}

export async function deleteSeminarioAction(id: string): Promise<ActionResult> {
    if (!(await requireAdminId())) return { error: 'Não autorizado.' };
    const admin = createAdminClient();

    // Nunca apaga seminário com inscrição paga ou PIX em andamento.
    const { count } = await admin.from('seminario_inscricoes')
        .select('id', { count: 'exact', head: true })
        .eq('seminario_id', id)
        .in('status', ['pago', 'aguardando_pagamento']);
    if (count && count > 0) {
        return { error: 'Este seminário tem inscrições. Encerre-o em vez de excluir.' };
    }
    const { error } = await admin.from('seminarios').delete().eq('id', id);
    if (error) return { error: 'Erro ao excluir o seminário.' };
    revalidar(id);
    return { success: true };
}
