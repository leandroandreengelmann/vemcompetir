import { createAdminClient } from '@/lib/supabase/admin';

export interface SeminarioFeeResult {
    fee: number;
    source: 'SEMINARIO_SPECIFIC' | 'GLOBAL_DEFAULT' | 'NONE';
}

/**
 * Taxa da plataforma por inscrição de seminário (mesma regra dos campeonatos,
 * mas com chave própria para não misturar com a taxa dos eventos):
 * seminario_tax_{id} -> own_event_registration_tax (padrão global) -> 0
 */
export async function getSeminarioFee(seminarioId: string): Promise<SeminarioFeeResult> {
    const supabase = createAdminClient();

    const { data: specific } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', `seminario_tax_${seminarioId}`)
        .maybeSingle();

    if (specific?.value) {
        const fee = parseFloat(specific.value);
        if (!isNaN(fee) && fee > 0) return { fee, source: 'SEMINARIO_SPECIFIC' };
    }

    const { data: global } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', 'own_event_registration_tax')
        .maybeSingle();

    if (global?.value) {
        const fee = parseFloat(global.value);
        if (!isNaN(fee) && fee > 0) return { fee, source: 'GLOBAL_DEFAULT' };
    }

    return { fee: 0, source: 'NONE' };
}
