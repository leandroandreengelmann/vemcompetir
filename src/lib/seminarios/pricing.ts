import type { Ingresso, IngressoSexo, Ocupacao, SeminarioComIngressos } from './types';

/**
 * O cadastro tem valores misturados ('M'/'Masculino', 'F'/'Feminino', vazio).
 * Normaliza para 'M' | 'F' | null.
 */
export function normalizeSexo(raw: string | null | undefined): IngressoSexo | null {
    const v = (raw ?? '').toString().trim().toLowerCase();
    if (v === 'm' || v === 'masculino' || v === 'male') return 'M';
    if (v === 'f' || v === 'feminino' || v === 'female') return 'F';
    return null;
}

/**
 * Escolhe o ingresso do participante pelo sexo do perfil:
 * 1) ingresso específico do sexo; 2) ingresso "todos" (sexo null).
 * Retorna null se não houver ingresso aplicável.
 */
export function pickIngresso(ingressos: Ingresso[], sexo: IngressoSexo | null): Ingresso | null {
    const ativos = ingressos.filter((i) => i.ativo);
    const todos = ativos.find((i) => i.sexo === null) ?? null;
    if (sexo) {
        return ativos.find((i) => i.sexo === sexo) ?? todos;
    }
    return todos;
}

/** True se o seminário só tem ingressos específicos por sexo (precisa do sexo no perfil). */
export function exigeSexo(ingressos: Ingresso[]): boolean {
    const ativos = ingressos.filter((i) => i.ativo);
    return ativos.length > 0 && ativos.every((i) => i.sexo !== null);
}

/**
 * Vagas restantes de um ingresso considerando o limite do ingresso e o
 * limite total do seminário. null = ilimitado.
 */
export function vagasRestantes(
    ingresso: Pick<Ingresso, 'id' | 'vagas'>,
    maxTotal: number | null,
    ocupacao: Ocupacao
): number | null {
    const limites: number[] = [];
    if (ingresso.vagas !== null) {
        limites.push(ingresso.vagas - (ocupacao.porIngresso[ingresso.id] ?? 0));
    }
    if (maxTotal !== null) {
        limites.push(maxTotal - ocupacao.total);
    }
    if (limites.length === 0) return null;
    return Math.max(0, Math.min(...limites));
}

export function seminarioEsgotado(seminario: SeminarioComIngressos, ocupacao: Ocupacao): boolean {
    const ativos = seminario.ingressos.filter((i) => i.ativo);
    if (ativos.length === 0) return true;
    return ativos.every((i) => vagasRestantes(i, seminario.max_total, ocupacao) === 0);
}

/** Menor valor entre os ingressos ativos (para o card "a partir de"). */
export function menorPreco(ingressos: Ingresso[]): number | null {
    const precos = ingressos.filter((i) => i.ativo).map((i) => Number(i.price));
    return precos.length ? Math.min(...precos) : null;
}
