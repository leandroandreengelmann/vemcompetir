import { describe, expect, it } from 'vitest';
import { exigeSexo, menorPreco, normalizeSexo, pickIngresso, seminarioEsgotado, vagasRestantes } from '../pricing';
import { isoToLocalDateTime, localDateTimeToIso } from '../urls';
import type { Ingresso, SeminarioComIngressos } from '../types';

const ing = (over: Partial<Ingresso>): Ingresso => ({
    id: 'i1', seminario_id: 's1', nome: 'Ingresso', sexo: null, price: 100, vagas: null, ativo: true, ...over,
});

describe('normalizeSexo', () => {
    it('aceita as variações que existem no cadastro', () => {
        expect(normalizeSexo('M')).toBe('M');
        expect(normalizeSexo('Masculino')).toBe('M');
        expect(normalizeSexo(' masculino ')).toBe('M');
        expect(normalizeSexo('F')).toBe('F');
        expect(normalizeSexo('Feminino')).toBe('F');
    });
    it('vazio ou desconhecido vira null', () => {
        expect(normalizeSexo(null)).toBeNull();
        expect(normalizeSexo('')).toBeNull();
        expect(normalizeSexo('outro')).toBeNull();
    });
});

describe('pickIngresso', () => {
    const masc = ing({ id: 'm', sexo: 'M', price: 120 });
    const fem = ing({ id: 'f', sexo: 'F', price: 80 });
    const todos = ing({ id: 't', sexo: null, price: 100 });

    it('escolhe o ingresso do sexo do participante (preços diferentes)', () => {
        expect(pickIngresso([masc, fem], 'M')?.price).toBe(120);
        expect(pickIngresso([masc, fem], 'F')?.price).toBe(80);
    });
    it('usa o ingresso "todos" quando não há um do sexo', () => {
        expect(pickIngresso([todos], 'M')?.id).toBe('t');
        expect(pickIngresso([todos], null)?.id).toBe('t');
        expect(pickIngresso([masc, todos], 'F')?.id).toBe('t');
    });
    it('o ingresso do sexo vence o "todos"', () => {
        expect(pickIngresso([todos, fem], 'F')?.id).toBe('f');
    });
    it('sem sexo no perfil e só ingressos por sexo: não escolhe nada', () => {
        expect(pickIngresso([masc, fem], null)).toBeNull();
    });
    it('ignora ingressos inativos', () => {
        expect(pickIngresso([ing({ id: 'x', sexo: 'M', ativo: false })], 'M')).toBeNull();
    });
});

describe('exigeSexo', () => {
    it('true só quando todos os ingressos ativos são por sexo', () => {
        expect(exigeSexo([ing({ sexo: 'M' }), ing({ id: 'b', sexo: 'F' })])).toBe(true);
        expect(exigeSexo([ing({ sexo: null })])).toBe(false);
        expect(exigeSexo([])).toBe(false);
    });
});

describe('vagasRestantes', () => {
    const ocup = { total: 7, porIngresso: { a: 3, b: 4 } };
    it('null quando não há nenhum limite', () => {
        expect(vagasRestantes({ id: 'a', vagas: null }, null, ocup)).toBeNull();
    });
    it('limite do ingresso', () => {
        expect(vagasRestantes({ id: 'a', vagas: 10 }, null, ocup)).toBe(7);
    });
    it('limite total do seminário', () => {
        expect(vagasRestantes({ id: 'a', vagas: null }, 10, ocup)).toBe(3);
    });
    it('vale o menor dos dois limites', () => {
        expect(vagasRestantes({ id: 'a', vagas: 4 }, 10, ocup)).toBe(1);
        expect(vagasRestantes({ id: 'b', vagas: 20 }, 9, ocup)).toBe(2);
    });
    it('nunca negativo', () => {
        expect(vagasRestantes({ id: 'a', vagas: 2 }, null, ocup)).toBe(0);
    });
});

describe('seminarioEsgotado / menorPreco', () => {
    const base = { max_total: null } as SeminarioComIngressos;
    it('esgotado só quando todos os ingressos ativos estão sem vaga', () => {
        const s = { ...base, ingressos: [ing({ id: 'a', vagas: 1 }), ing({ id: 'b', vagas: 5 })] } as SeminarioComIngressos;
        expect(seminarioEsgotado(s, { total: 1, porIngresso: { a: 1 } })).toBe(false);
        expect(seminarioEsgotado(s, { total: 6, porIngresso: { a: 1, b: 5 } })).toBe(true);
    });
    it('sem ingressos ativos conta como esgotado', () => {
        expect(seminarioEsgotado({ ...base, ingressos: [] } as SeminarioComIngressos, { total: 0, porIngresso: {} })).toBe(true);
    });
    it('menor preço entre os ativos', () => {
        expect(menorPreco([ing({ price: 120 }), ing({ id: 'b', price: 80 }), ing({ id: 'c', price: 10, ativo: false })])).toBe(80);
        expect(menorPreco([])).toBeNull();
    });
});

describe('data e hora no fuso de Mato Grosso', () => {
    it('datetime-local vira instante com UTC-4 e volta igual', () => {
        const iso = localDateTimeToIso('2026-12-13T09:00');
        expect(iso).toBe('2026-12-13T09:00:00-04:00');
        expect(new Date(iso!).toISOString()).toBe('2026-12-13T13:00:00.000Z');
        expect(isoToLocalDateTime('2026-12-13T13:00:00.000Z')).toBe('2026-12-13T09:00');
    });
    it('rejeita formato inválido', () => {
        expect(localDateTimeToIso('13/12/2026 09:00')).toBeNull();
        expect(localDateTimeToIso('')).toBeNull();
    });
});
