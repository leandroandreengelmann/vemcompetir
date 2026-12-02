'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftIcon, SpinnerGapIcon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { showToast } from '@/lib/toast';
import { getSeminarioCoverUrl, isoToLocalDateTime } from '@/lib/seminarios/urls';
import { createSeminarioAction, updateSeminarioAction } from '../actions';

interface Academy { id: string; full_name: string; gym_name?: string | null; tenant_id: string }

export interface SeminarioFormData {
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
    max_total: number | null;
    ingressos: { sexo: 'M' | 'F' | null; price: number; vagas: number | null; ativo: boolean }[];
}

type Modo = 'unico' | 'por_sexo';
interface Linha { ativo: boolean; price: string; vagas: string }

const label = 'text-panel-sm font-medium leading-none';
const hint = 'text-xs text-muted-foreground';

export default function SeminarioForm({ academies, initialData }: { academies: Academy[]; initialData?: SeminarioFormData }) {
    const router = useRouter();
    const isEdit = !!initialData;
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [tenantId, setTenantId] = useState(initialData?.tenant_id ?? '');
    const [removerImagem, setRemoverImagem] = useState(false);

    const ativos = (initialData?.ingressos ?? []).filter((i) => i.ativo);
    const [modo, setModo] = useState<Modo>(ativos.some((i) => i.sexo !== null) ? 'por_sexo' : 'unico');
    const linha = (sexo: 'M' | 'F' | null): Linha => {
        const i = ativos.find((x) => x.sexo === sexo);
        return { ativo: !!i, price: i ? String(i.price) : '', vagas: i?.vagas != null ? String(i.vagas) : '' };
    };
    const [todos, setTodos] = useState<Linha>({ ...linha(null), ativo: true });
    const [masc, setMasc] = useState<Linha>(isEdit ? linha('M') : { ativo: true, price: '', vagas: '' });
    const [fem, setFem] = useState<Linha>(isEdit ? linha('F') : { ativo: true, price: '', vagas: '' });

    const capa = removerImagem ? null : getSeminarioCoverUrl(initialData?.image_path);

    async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setError(null);

        const ingressos =
            modo === 'unico'
                ? [{ sexo: null, price: todos.price, vagas: todos.vagas }]
                : [
                      ...(masc.ativo ? [{ sexo: 'M', price: masc.price, vagas: masc.vagas }] : []),
                      ...(fem.ativo ? [{ sexo: 'F', price: fem.price, vagas: fem.vagas }] : []),
                  ];

        const fd = new FormData(e.currentTarget);
        fd.set('tenant_id', tenantId);
        fd.set('ingressos', JSON.stringify(ingressos));
        if (isEdit) {
            fd.set('id', initialData!.id);
            if (removerImagem) fd.set('remove_image', '1');
        }

        setLoading(true);
        const res = isEdit ? await updateSeminarioAction(fd) : await createSeminarioAction(fd);
        setLoading(false);

        if ('error' in res) {
            setError(res.error);
            window.scrollTo({ top: 0, behavior: 'smooth' });
            // seminário criado mas imagem falhou: leva para a edição
            return;
        }
        showToast.success(isEdit ? 'Seminário atualizado.' : 'Seminário criado. Revise e publique quando estiver pronto.');
        router.push(isEdit ? '/admin/dashboard/seminarios' : `/admin/dashboard/seminarios/${res.id}/editar`);
        router.refresh();
    }

    const campoIngresso = (titulo: string, v: Linha, set: (l: Linha) => void, idBase: string, opcional: boolean) => (
        <fieldset className="space-y-3 rounded-2xl border border-border p-4">
            <legend className="px-1 text-panel-sm font-semibold">{titulo}</legend>
            {opcional && (
                <div className="flex items-center gap-2">
                    <input id={`${idBase}-ativo`} type="checkbox" checked={v.ativo} disabled={loading} className="size-4 accent-primary"
                        onChange={(e) => set({ ...v, ativo: e.target.checked })} />
                    <label htmlFor={`${idBase}-ativo`} className={label}>Vender este ingresso</label>
                </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <label htmlFor={`${idBase}-price`} className={label}>Valor (R$) *</label>
                    <Input id={`${idBase}-price`} inputMode="decimal" variant="lg" placeholder="Ex: 120,00" value={v.price}
                        disabled={loading || !v.ativo} required={v.ativo} autoComplete="off"
                        onChange={(e) => set({ ...v, price: e.target.value })} />
                </div>
                <div className="space-y-2">
                    <label htmlFor={`${idBase}-vagas`} className={label}>Vagas</label>
                    <Input id={`${idBase}-vagas`} inputMode="numeric" variant="lg" placeholder="Sem limite" value={v.vagas}
                        disabled={loading || !v.ativo} autoComplete="off" aria-describedby={`${idBase}-vagas-hint`}
                        onChange={(e) => set({ ...v, vagas: e.target.value })} />
                    <p id={`${idBase}-vagas-hint`} className={hint}>Deixe vazio para não limitar.</p>
                </div>
            </div>
        </fieldset>
    );

    return (
        <div className="mx-auto w-full max-w-4xl space-y-6 pb-16">
            <div className="space-y-2">
                <Link href="/admin/dashboard/seminarios" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
                    <ArrowLeftIcon size={16} /> Seminários
                </Link>
                <h1 className="text-panel-lg font-bold">{isEdit ? 'Editar seminário' : 'Novo seminário'}</h1>
            </div>

            {error && <div role="alert" className="rounded-lg bg-destructive/15 p-3 text-center text-base text-destructive">{error}</div>}

            <form onSubmit={onSubmit} className="space-y-10" aria-label={isEdit ? 'Editar seminário' : 'Novo seminário'}>
                <section className="space-y-4">
                    <h2 className="border-b pb-2 text-panel-md font-semibold">Identificação</h2>
                    <div className="space-y-2">
                        <label htmlFor="tenant" className={label}>Academia / Equipe *</label>
                        <Select disabled={loading} value={tenantId} onValueChange={setTenantId}>
                            <SelectTrigger id="tenant" className="h-12 rounded-xl border-input bg-transparent shadow-xs">
                                <SelectValue placeholder="Selecione a academia" />
                            </SelectTrigger>
                            <SelectContent>
                                {academies.map((a) => (
                                    <SelectItem key={a.tenant_id} value={a.tenant_id}>{a.gym_name || a.full_name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="space-y-2">
                        <label htmlFor="title" className={label}>Título *</label>
                        <Input id="title" name="title" variant="lg" required maxLength={160} disabled={loading}
                            defaultValue={initialData?.title} placeholder="Ex: Seminário de Passagem de Guarda" />
                    </div>
                    <div className="space-y-2">
                        <label htmlFor="description" className={label}>Descrição</label>
                        <textarea id="description" name="description" rows={5} maxLength={5000} disabled={loading}
                            defaultValue={initialData?.description ?? ''}
                            className="w-full rounded-xl border border-input bg-transparent px-4 py-3 text-body shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            placeholder="Conteúdo, professor, o que levar…" />
                    </div>
                </section>

                <section className="space-y-4">
                    <h2 className="border-b pb-2 text-panel-md font-semibold">Quando e onde</h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <label htmlFor="event_date" className={label}>Data e horário de início *</label>
                            <Input id="event_date" name="event_date" type="datetime-local" variant="lg" required disabled={loading}
                                defaultValue={initialData ? isoToLocalDateTime(initialData.event_date) : ''} aria-describedby="tz-hint" />
                            <p id="tz-hint" className={hint}>Horário de Mato Grosso.</p>
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="registration_end_date" className={label}>Inscrições até (opcional)</label>
                            <Input id="registration_end_date" name="registration_end_date" type="date" variant="lg" disabled={loading}
                                defaultValue={initialData?.registration_end_date ?? ''} />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <label htmlFor="location" className={label}>Nome do local</label>
                        <Input id="location" name="location" variant="lg" disabled={loading} defaultValue={initialData?.location ?? ''} placeholder="Ex: Ginásio Municipal" autoComplete="off" />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-4">
                        <div className="space-y-2 sm:col-span-3">
                            <label htmlFor="address_street" className={label}>Rua</label>
                            <Input id="address_street" name="address_street" variant="lg" disabled={loading} defaultValue={initialData?.address_street ?? ''} autoComplete="off" />
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="address_number" className={label}>Número</label>
                            <Input id="address_number" name="address_number" variant="lg" disabled={loading} defaultValue={initialData?.address_number ?? ''} autoComplete="off" />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <label htmlFor="address_neighborhood" className={label}>Bairro</label>
                            <Input id="address_neighborhood" name="address_neighborhood" variant="lg" disabled={loading} defaultValue={initialData?.address_neighborhood ?? ''} autoComplete="off" />
                        </div>
                        <div className="space-y-2 sm:col-span-2">
                            <label htmlFor="address_zip" className={label}>CEP</label>
                            <Input id="address_zip" name="address_zip" variant="lg" inputMode="numeric" disabled={loading} defaultValue={initialData?.address_zip ?? ''} autoComplete="off" />
                        </div>
                        <div className="space-y-2 sm:col-span-3">
                            <label htmlFor="address_city" className={label}>Cidade</label>
                            <Input id="address_city" name="address_city" variant="lg" disabled={loading} defaultValue={initialData?.address_city ?? ''} autoComplete="off" />
                        </div>
                        <div className="space-y-2">
                            <label htmlFor="address_state" className={label}>UF</label>
                            <Input id="address_state" name="address_state" variant="lg" maxLength={2} className="uppercase" disabled={loading} defaultValue={initialData?.address_state ?? ''} autoComplete="off" />
                        </div>
                    </div>
                </section>

                <section className="space-y-4">
                    <h2 className="border-b pb-2 text-panel-md font-semibold">Imagem</h2>
                    {capa && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={capa} alt="Imagem atual do seminário" className="max-h-56 rounded-xl border object-contain" />
                    )}
                    <div className="space-y-2">
                        <label htmlFor="image" className={label}>{capa ? 'Trocar imagem' : 'Enviar imagem'}</label>
                        <Input id="image" name="image" type="file" accept="image/jpeg,image/png,image/webp" disabled={loading} aria-describedby="img-hint" />
                        <p id="img-hint" className={hint}>JPG, PNG ou WebP, até 5 MB.</p>
                    </div>
                    {isEdit && initialData?.image_path && (
                        <div className="flex items-center gap-2">
                            <input id="rm-img" type="checkbox" className="size-4 accent-primary" checked={removerImagem} onChange={(e) => setRemoverImagem(e.target.checked)} />
                            <label htmlFor="rm-img" className={label}>Remover a imagem atual</label>
                        </div>
                    )}
                </section>

                <section className="space-y-4">
                    <h2 className="border-b pb-2 text-panel-md font-semibold">Valores e vagas</h2>
                    <fieldset className="space-y-2">
                        <legend className={label}>Como cobrar?</legend>
                        <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
                            <label className="flex items-center gap-2 text-panel-sm font-medium">
                                <input type="radio" name="modo" className="size-4 accent-primary" checked={modo === 'unico'} disabled={loading} onChange={() => setModo('unico')} />
                                Mesmo valor para todos
                            </label>
                            <label className="flex items-center gap-2 text-panel-sm font-medium">
                                <input type="radio" name="modo" className="size-4 accent-primary" checked={modo === 'por_sexo'} disabled={loading} onChange={() => setModo('por_sexo')} />
                                Valor diferente para masculino e feminino
                            </label>
                        </div>
                    </fieldset>

                    {modo === 'unico' ? (
                        campoIngresso('Todos os participantes', todos, setTodos, 'todos', false)
                    ) : (
                        <div className="grid gap-4 md:grid-cols-2">
                            {campoIngresso('Masculino', masc, setMasc, 'masc', true)}
                            {campoIngresso('Feminino', fem, setFem, 'fem', true)}
                        </div>
                    )}

                    <div className="space-y-2">
                        <label htmlFor="max_total" className={label}>Limite total de vagas (opcional)</label>
                        <Input id="max_total" name="max_total" inputMode="numeric" variant="lg" className="max-w-xs" placeholder="Sem limite" disabled={loading}
                            defaultValue={initialData?.max_total ?? ''} autoComplete="off" aria-describedby="max-hint" />
                        <p id="max-hint" className={hint}>Vale para o seminário todo, somando os ingressos. Vale o menor limite.</p>
                    </div>
                </section>

                <div className="flex justify-end gap-3">
                    <Button type="button" variant="outline" size="lg" disabled={loading} onClick={() => router.push('/admin/dashboard/seminarios')}>Cancelar</Button>
                    <Button type="submit" size="lg" disabled={loading || !tenantId}>
                        {loading && <SpinnerGapIcon className="animate-spin" />}
                        {isEdit ? 'Salvar alterações' : 'Criar seminário'}
                    </Button>
                </div>
            </form>
        </div>
    );
}
