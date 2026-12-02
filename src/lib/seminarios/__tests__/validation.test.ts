import { describe, expect, it } from 'vitest';
import { parseIngressos, parseSeminarioForm } from '../validation';

const TENANT = '11111111-1111-4111-8111-111111111111';

function form(over: Record<string, string> = {}) {
    const fd = new FormData();
    const base: Record<string, string> = {
        tenant_id: TENANT,
        title: 'Seminário de Passagem',
        event_date: '2026-12-20T14:30',
        ingressos: JSON.stringify([{ sexo: null, price: '100', vagas: '' }]),
        ...over,
    };
    for (const [k, v] of Object.entries(base)) fd.set(k, v);
    return fd;
}

describe('parseIngressos', () => {
    it('um preço para todos', () => {
        const r = parseIngressos([{ sexo: null, price: 150, vagas: null }]);
        expect(r).toEqual({ ok: true, value: [{ id: undefined, sexo: null, price: 150, vagas: null }] });
    });
    it('preços diferentes por sexo, com vagas dinâmicas', () => {
        const r = parseIngressos([
            { sexo: 'M', price: '120,50', vagas: '30' },
            { sexo: 'F', price: '80', vagas: '' },
        ]);
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.value[0]).toMatchObject({ sexo: 'M', price: 120.5, vagas: 30 });
            expect(r.value[1]).toMatchObject({ sexo: 'F', price: 80, vagas: null });
        }
    });
    it('aceita só feminino (seminário só para mulheres)', () => {
        expect(parseIngressos([{ sexo: 'F', price: 50, vagas: null }]).ok).toBe(true);
    });
    it('rejeita lista vazia, valor zero/negativo e vagas inválidas', () => {
        expect(parseIngressos([]).ok).toBe(false);
        expect(parseIngressos([{ sexo: null, price: 0, vagas: null }]).ok).toBe(false);
        expect(parseIngressos([{ sexo: null, price: -5, vagas: null }]).ok).toBe(false);
        expect(parseIngressos([{ sexo: null, price: 'abc', vagas: null }]).ok).toBe(false);
        expect(parseIngressos([{ sexo: null, price: 10, vagas: '0' }]).ok).toBe(false);
        expect(parseIngressos([{ sexo: null, price: 10, vagas: '1.5' }]).ok).toBe(false);
    });
    it('rejeita sexo repetido e "todos" misturado com sexo', () => {
        expect(parseIngressos([{ sexo: 'M', price: 10, vagas: null }, { sexo: 'M', price: 20, vagas: null }]).ok).toBe(false);
        expect(parseIngressos([{ sexo: null, price: 10, vagas: null }, { sexo: 'F', price: 20, vagas: null }]).ok).toBe(false);
    });
    it('rejeita JSON quebrado e sexo desconhecido', () => {
        expect(parseIngressos('{nao-e-json').ok).toBe(false);
        expect(parseIngressos([{ sexo: 'X', price: 10, vagas: null }]).ok).toBe(false);
    });
});

describe('parseSeminarioForm', () => {
    it('formulário válido converte data/hora para o fuso de Mato Grosso', () => {
        const r = parseSeminarioForm(form());
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.value.event_date).toBe('2026-12-20T14:30:00-04:00');
            expect(r.value.max_total).toBeNull();
            expect(r.value.address_state).toBeNull();
        }
    });
    it('normaliza UF e CEP e aceita limite total', () => {
        const r = parseSeminarioForm(form({ address_state: 'mt', address_zip: '78.525-000', max_total: '40' }));
        expect(r.ok).toBe(true);
        if (r.ok) {
            expect(r.value.address_state).toBe('MT');
            expect(r.value.address_zip).toBe('78525000');
            expect(r.value.max_total).toBe(40);
        }
    });
    it('campos obrigatórios', () => {
        expect(parseSeminarioForm(form({ tenant_id: '' })).ok).toBe(false);
        expect(parseSeminarioForm(form({ tenant_id: 'abc' })).ok).toBe(false);
        expect(parseSeminarioForm(form({ title: '  ' })).ok).toBe(false);
        expect(parseSeminarioForm(form({ event_date: '' })).ok).toBe(false);
        expect(parseSeminarioForm(form({ event_date: '20/12/2026 14:30' })).ok).toBe(false);
        expect(parseSeminarioForm(form({ max_total: '0' })).ok).toBe(false);
        expect(parseSeminarioForm(form({ registration_end_date: '20/12/2026' })).ok).toBe(false);
    });
});
