import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Ingresso, Ocupacao, Seminario, SeminarioComIngressos } from './types';

const INGRESSO_COLS = 'id, seminario_id, nome, sexo, price, vagas, ativo';

function mapIngressos(rows: any[] | null | undefined): Ingresso[] {
    return (rows ?? [])
        .map((i) => ({ ...i, price: Number(i.price) }) as Ingresso)
        .sort((a, b) => Number(a.price) - Number(b.price));
}

/** Seminários publicados e futuros (RLS já limita ao público). */
export const getPublishedSeminarios = cache(async (): Promise<SeminarioComIngressos[]> => {
    const supabase = await createClient();
    const { data, error } = await supabase
        .from('seminarios')
        .select(`*, ingressos:seminario_ingressos(${INGRESSO_COLS})`)
        .eq('status', 'publicado')
        .gt('event_date', new Date().toISOString())
        .order('event_date', { ascending: true });

    if (error) {
        console.error('[seminarios] erro ao listar publicados:', error.message);
        return [];
    }
    return (data ?? []).map((s: any) => ({ ...(s as Seminario), ingressos: mapIngressos(s.ingressos) }));
});

export const getPublishedSeminarioById = cache(
    async (id: string): Promise<SeminarioComIngressos | null> => {
        const supabase = await createClient();
        const { data, error } = await supabase
            .from('seminarios')
            .select(`*, ingressos:seminario_ingressos(${INGRESSO_COLS})`)
            .eq('id', id)
            .eq('status', 'publicado')
            .maybeSingle();

        if (error || !data) return null;
        return { ...(data as Seminario), ingressos: mapIngressos((data as any).ingressos) };
    }
);

/**
 * Vagas ocupadas: inscrições pagas + reservas com PIX ainda dentro do prazo.
 * Usa o cliente admin porque o público não pode ler inscrições de outras pessoas
 * (devolve só números, nunca dados pessoais).
 */
export async function getOcupacao(seminarioId: string): Promise<Ocupacao> {
    const admin = createAdminClient();
    const { data } = await admin
        .from('seminario_inscricoes')
        .select('ingresso_id, status, expires_at')
        .eq('seminario_id', seminarioId)
        .in('status', ['pago', 'aguardando_pagamento']);

    const agora = Date.now();
    const porIngresso: Record<string, number> = {};
    let total = 0;
    for (const r of data ?? []) {
        const viva =
            r.status === 'pago' ||
            (r.status === 'aguardando_pagamento' && (!r.expires_at || new Date(r.expires_at).getTime() > agora));
        if (!viva) continue;
        total++;
        porIngresso[r.ingresso_id] = (porIngresso[r.ingresso_id] ?? 0) + 1;
    }
    return { total, porIngresso };
}
