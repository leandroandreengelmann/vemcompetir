import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

/**
 * Situação da inscrição do usuário logado em um seminário.
 * Usa o cliente do usuário: a RLS só deixa ele ver as próprias inscrições/pagamentos.
 */
export async function GET(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
    const { id } = await ctx.params;
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ status: null, logged: false });

    const { data: insc } = await supabase
        .from('seminario_inscricoes')
        .select('status, expires_at, payment_id, price')
        .eq('seminario_id', id)
        .eq('athlete_id', user.id)
        .in('status', ['pago', 'aguardando_pagamento'])
        .maybeSingle();

    if (!insc) return NextResponse.json({ status: null, logged: true });
    if (insc.status === 'pago') return NextResponse.json({ status: 'pago', logged: true });

    const viva = !insc.expires_at || new Date(insc.expires_at).getTime() > Date.now();
    if (!viva || !insc.payment_id) return NextResponse.json({ status: null, logged: true });

    const { data: pg } = await supabase
        .from('seminario_pagamentos')
        .select('status, pix_qr_code, pix_payload, pix_expiration')
        .eq('id', insc.payment_id)
        .maybeSingle();

    if (!pg || !['PENDING', 'CONFIRMED'].includes(pg.status)) {
        return NextResponse.json({ status: null, logged: true });
    }

    return NextResponse.json({
        status: 'aguardando_pagamento',
        logged: true,
        value: Number(insc.price),
        pix_qr_code: pg.pix_qr_code,
        pix_payload: pg.pix_payload,
        pix_expiration: pg.pix_expiration,
    });
}
