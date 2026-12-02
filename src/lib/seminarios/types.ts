export type SeminarioStatus = 'rascunho' | 'publicado' | 'encerrado';
export type IngressoSexo = 'M' | 'F';

export interface Ingresso {
    id: string;
    seminario_id: string;
    nome: string;
    /** null = vale para todos */
    sexo: IngressoSexo | null;
    price: number;
    /** null = sem limite */
    vagas: number | null;
    ativo: boolean;
}

export interface Seminario {
    id: string;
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
    image_path: string | null;
    /** null = sem limite */
    max_total: number | null;
    inscricoes_encerradas: boolean;
    status: SeminarioStatus;
    created_at: string;
}

export interface SeminarioComIngressos extends Seminario {
    ingressos: Ingresso[];
}

/** Vagas ocupadas (pagas + reservadas com PIX pendente). */
export interface Ocupacao {
    total: number;
    porIngresso: Record<string, number>;
}
