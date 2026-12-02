import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarBlankIcon, ClockIcon, MapPinIcon, ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr';
import { PublicHeader } from '@/components/layout/PublicHeader';
import { PublicFooter } from '@/components/layout/PublicFooter';
import { createClient } from '@/lib/supabase/server';
import { getOcupacao, getPublishedSeminarioById } from '@/lib/seminarios/data';
import { exigeSexo, normalizeSexo, pickIngresso, seminarioEsgotado, vagasRestantes } from '@/lib/seminarios/pricing';
import { formatBRL, formatSeminarioDate, getSeminarioCoverUrl } from '@/lib/seminarios/urls';
import { InscricaoPanel, type InscricaoPanelProps } from './inscricao-panel';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
    const { id } = await params;
    const s = await getPublishedSeminarioById(id);
    return { title: s ? `${s.title} — Seminário` : 'Seminário' };
}

export default async function SeminarioPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const seminario = await getPublishedSeminarioById(id);
    if (!seminario) notFound();

    const ocupacao = await getOcupacao(seminario.id);
    const ativos = seminario.ingressos.filter((i) => i.ativo);

    // Quem está vendo? (define o que o painel de inscrição mostra)
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    let role: string | null = null;
    let sexo: ReturnType<typeof normalizeSexo> = null;
    if (user) {
        const { data: profile } = await supabase.from('profiles').select('role, sexo').eq('id', user.id).maybeSingle();
        role = profile?.role ?? null;
        sexo = normalizeSexo(profile?.sexo);
    }

    const meu = user && role === 'atleta' ? pickIngresso(seminario.ingressos, sexo) : null;
    const prazoVencido =
        !!seminario.registration_end_date &&
        seminario.registration_end_date <
            new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Cuiaba' }).format(new Date());

    let modo: InscricaoPanelProps['modo'];
    if (seminario.inscricoes_encerradas || prazoVencido) modo = 'encerrado';
    else if (seminarioEsgotado(seminario, ocupacao)) modo = 'esgotado';
    else if (!user) modo = 'visitante';
    else if (role !== 'atleta') modo = 'sem_permissao';
    else if (!meu) modo = !sexo && exigeSexo(ativos) ? 'perfil_incompleto' : 'esgotado';
    else if (vagasRestantes(meu, seminario.max_total, ocupacao) === 0) modo = 'esgotado';
    else modo = 'ok';

    const { data, hora } = formatSeminarioDate(seminario.event_date);
    const cover = getSeminarioCoverUrl(seminario.image_path);
    const endereco = [
        [seminario.address_street, seminario.address_number].filter(Boolean).join(', '),
        seminario.address_neighborhood,
        [seminario.address_city, seminario.address_state].filter(Boolean).join(' - '),
    ].filter(Boolean).join(' · ');

    return (
        <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
            <PublicHeader />
            <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-16 pt-[calc(4rem+1.5rem)] sm:px-6 sm:pt-[calc(var(--header-height,90px)+2rem)]">
                <Link href="/" className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground">
                    <ArrowLeftIcon className="h-4 w-4" aria-hidden="true" /> Voltar
                </Link>

                <div className="grid gap-8 md:grid-cols-12 md:gap-10">
                    <div className="space-y-6 md:col-span-5">
                        {cover ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={cover} alt={`Cartaz do seminário ${seminario.title}`} className="w-full rounded-2xl border border-border/50 object-cover shadow-sm" />
                        ) : (
                            <div className="flex aspect-square w-full items-center justify-center rounded-2xl bg-muted/50" aria-hidden="true">
                                <CalendarBlankIcon className="h-12 w-12 text-muted-foreground/30" />
                            </div>
                        )}
                    </div>

                    <div className="space-y-6 md:col-span-7">
                        <header className="space-y-3">
                            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-primary">Seminário</span>
                            <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">{seminario.title}</h1>
                        </header>

                        <ul className="space-y-3 text-base font-medium">
                            <li className="flex items-start gap-3">
                                <CalendarBlankIcon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                <span className="capitalize">{data}</span>
                            </li>
                            <li className="flex items-start gap-3">
                                <ClockIcon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                <span>Início às {hora}</span>
                            </li>
                            <li className="flex items-start gap-3">
                                <MapPinIcon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                                <span>
                                    {seminario.location && <strong className="block">{seminario.location}</strong>}
                                    {endereco && <span className="text-muted-foreground">{endereco}</span>}
                                </span>
                            </li>
                        </ul>

                        {seminario.description && (
                            <p className="whitespace-pre-line text-base leading-relaxed text-muted-foreground">{seminario.description}</p>
                        )}

                        <section aria-labelledby="valores-titulo">
                            <h2 id="valores-titulo" className="mb-2 text-lg font-bold">Valores</h2>
                            <ul className="divide-y divide-border rounded-2xl border border-border bg-white">
                                {ativos.map((i) => {
                                    const rest = vagasRestantes(i, seminario.max_total, ocupacao);
                                    return (
                                        <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-3">
                                            <span className="font-semibold">{i.nome}</span>
                                            <span className="flex items-center gap-3">
                                                {rest === 0 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-xs font-bold text-rose-700">Esgotado</span>}
                                                {rest !== null && rest > 0 && rest <= 10 && <span className="text-xs font-semibold text-amber-700">Restam {rest}</span>}
                                                <strong>{formatBRL(Number(i.price))}</strong>
                                            </span>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>

                        <InscricaoPanel
                            seminarioId={seminario.id}
                            modo={modo}
                            meuIngresso={meu ? { nome: meu.nome, price: Number(meu.price), restantes: vagasRestantes(meu, seminario.max_total, ocupacao) } : null}
                        />
                    </div>
                </div>
            </main>
            <PublicFooter />
        </div>
    );
}
