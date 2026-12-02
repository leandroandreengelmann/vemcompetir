import { localDateTimeToIso } from './urls';
import type { IngressoSexo } from './types';

export interface IngressoInput {
    id?: string;
    sexo: IngressoSexo | null;
    price: number;
    vagas: number | null;
}

export interface SeminarioInput {
    tenant_id: string;
    title: string;
    description: string | null;
    event_date: string;
    registration_end_date: string | null;
    location: string | null;
    address_street: string | null;
    address_number: string | null;
    address_neighborhood: string | null;
    address_city: string | null;
    address_state: string | null;
    address_zip: string | null;
    max_total: number | null;
    ingressos: IngressoInput[];
}

export const INGRESSO_NOME: Record<'M' | 'F' | 'todos', string> = {
    M: 'Masculino',
    F: 'Feminino',
    todos: 'Inscrição',
};

export function nomeDoIngresso(sexo: IngressoSexo | null): string {
    return INGRESSO_NOME[sexo ?? 'todos'];
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optInt(raw: unknown, campo: string): Result<number | null> {
    const s = String(raw ?? '').trim();
    if (s === '') return { ok: true, value: null };
    if (!/^\d+$/.test(s)) return { ok: false, error: `${campo}: informe um número inteiro.` };
    const n = parseInt(s, 10);
    if (n <= 0 || n > 100000) return { ok: false, error: `${campo}: informe um número maior que zero.` };
    return { ok: true, value: n };
}

/**
 * Regras dos ingressos:
 *  - ou um único ingresso "todos" (sexo null),
 *  - ou um ingresso por sexo (M e/ou F), sem repetir sexo;
 *  - valor > 0; vagas vazio (sem limite) ou inteiro > 0.
 */
export function parseIngressos(raw: unknown): Result<IngressoInput[]> {
    let arr: unknown;
    try {
        arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
        return { ok: false, error: 'Ingressos inválidos.' };
    }
    if (!Array.isArray(arr) || arr.length === 0) {
        return { ok: false, error: 'Cadastre ao menos um ingresso.' };
    }
    if (arr.length > 2) return { ok: false, error: 'Use no máximo dois ingressos (masculino e feminino) ou um ingresso para todos.' };

    const out: IngressoInput[] = [];
    for (const item of arr as any[]) {
        const sexo = item?.sexo === 'M' || item?.sexo === 'F' ? (item.sexo as IngressoSexo) : item?.sexo === null ? null : undefined;
        if (sexo === undefined) return { ok: false, error: 'Ingresso com público inválido.' };

        const price = Number(String(item?.price ?? '').replace(',', '.'));
        if (!Number.isFinite(price) || price <= 0 || price > 100000) {
            return { ok: false, error: `Informe um valor maior que zero para o ingresso ${nomeDoIngresso(sexo).toLowerCase()}.` };
        }
        const vagas = optInt(item?.vagas, `Vagas do ingresso ${nomeDoIngresso(sexo).toLowerCase()}`);
        if (!vagas.ok) return vagas;

        const id = typeof item?.id === 'string' && UUID_RE.test(item.id) ? item.id : undefined;
        out.push({ id, sexo, price: Math.round(price * 100) / 100, vagas: vagas.value });
    }

    const sexos = out.map((i) => i.sexo);
    if (new Set(sexos).size !== sexos.length) return { ok: false, error: 'Não repita o mesmo público em dois ingressos.' };
    if (sexos.includes(null) && sexos.length > 1) {
        return { ok: false, error: 'Ou use um ingresso para todos, ou ingressos separados por sexo — não os dois.' };
    }
    return { ok: true, value: out };
}

function str(fd: FormData, k: string): string | null {
    const v = String(fd.get(k) ?? '').trim();
    return v === '' ? null : v;
}

export function parseSeminarioForm(fd: FormData): Result<SeminarioInput> {
    const tenant_id = str(fd, 'tenant_id');
    if (!tenant_id || !UUID_RE.test(tenant_id)) return { ok: false, error: 'Selecione a academia.' };

    const title = str(fd, 'title');
    if (!title) return { ok: false, error: 'Informe o título.' };
    if (title.length > 160) return { ok: false, error: 'Título muito longo (máx. 160 caracteres).' };

    const description = str(fd, 'description');
    if (description && description.length > 5000) return { ok: false, error: 'Descrição muito longa (máx. 5000 caracteres).' };

    const event_date = localDateTimeToIso(String(fd.get('event_date') ?? ''));
    if (!event_date) return { ok: false, error: 'Informe a data e o horário de início.' };

    const reg = str(fd, 'registration_end_date');
    if (reg && !/^\d{4}-\d{2}-\d{2}$/.test(reg)) return { ok: false, error: 'Data limite de inscrição inválida.' };

    const maxTotal = optInt(fd.get('max_total'), 'Limite total de vagas');
    if (!maxTotal.ok) return maxTotal;

    const ingressos = parseIngressos(fd.get('ingressos'));
    if (!ingressos.ok) return ingressos;

    const state = str(fd, 'address_state');
    return {
        ok: true,
        value: {
            tenant_id,
            title,
            description,
            event_date,
            registration_end_date: reg,
            location: str(fd, 'location'),
            address_street: str(fd, 'address_street'),
            address_number: str(fd, 'address_number'),
            address_neighborhood: str(fd, 'address_neighborhood'),
            address_city: str(fd, 'address_city'),
            address_state: state ? state.toUpperCase().slice(0, 2) : null,
            address_zip: str(fd, 'address_zip')?.replace(/\D/g, '') ?? null,
            max_total: maxTotal.value,
            ingressos: ingressos.value,
        },
    };
}
