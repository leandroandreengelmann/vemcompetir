/**
 * Utilidades sem código de servidor (podem ser usadas em Client Components).
 * A imagem fica no mesmo bucket público dos eventos.
 */
export function getSeminarioCoverUrl(path: string | null | undefined): string | null {
    if (!path) return null;
    return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/event-images/${path}`;
}

/** Mato Grosso não tem horário de verão: UTC-4 fixo. */
export const SEMINARIO_TIMEZONE = 'America/Cuiaba';
export const SEMINARIO_UTC_OFFSET = '-04:00';

/**
 * Converte o valor de um <input type="datetime-local"> ("2026-12-13T09:00")
 * em um instante ISO com o fuso de Mato Grosso, para o horário não mudar
 * conforme o fuso do servidor.
 */
export function localDateTimeToIso(value: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
    const iso = `${value}:00${SEMINARIO_UTC_OFFSET}`;
    return Number.isNaN(new Date(iso).getTime()) ? null : iso;
}

/** Inverso: instante ISO -> valor para <input type="datetime-local"> no fuso de MT. */
export function isoToLocalDateTime(iso: string): string {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: SEMINARIO_TIMEZONE,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(iso));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export function formatSeminarioDate(iso: string): { data: string; hora: string } {
    const d = new Date(iso);
    return {
        data: new Intl.DateTimeFormat('pt-BR', {
            timeZone: SEMINARIO_TIMEZONE, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
        }).format(d),
        hora: new Intl.DateTimeFormat('pt-BR', {
            timeZone: SEMINARIO_TIMEZONE, hour: '2-digit', minute: '2-digit',
        }).format(d),
    };
}

export function formatBRL(value: number): string {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}
