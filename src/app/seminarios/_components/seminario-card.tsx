import Link from 'next/link';
import { CalendarBlankIcon, ClockIcon, MapPinIcon } from '@phosphor-icons/react/dist/ssr';
import { formatBRL, formatSeminarioDate, getSeminarioCoverUrl } from '@/lib/seminarios/urls';
import { menorPreco } from '@/lib/seminarios/pricing';
import type { SeminarioComIngressos } from '@/lib/seminarios/types';

/** Card público de seminário: um único destino, então o link envolve o <article>. */
export function SeminarioCard({ seminario }: { seminario: SeminarioComIngressos }) {
    const cover = getSeminarioCoverUrl(seminario.image_path);
    const { data, hora } = formatSeminarioDate(seminario.event_date);
    const aPartirDe = menorPreco(seminario.ingressos);
    const temVariosPrecos = new Set(seminario.ingressos.filter((i) => i.ativo).map((i) => Number(i.price))).size > 1;
    const local = seminario.address_city
        ? `${seminario.address_city.trim()}${seminario.address_state ? `, ${seminario.address_state.trim()}` : ''}`
        : seminario.location || 'Local a definir';

    return (
        <Link href={`/seminarios/${seminario.id}`} className="block h-full rounded-[7px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
            <article className="group flex h-full flex-col overflow-hidden rounded-[7px] border border-border/50 bg-white shadow-sm transition-all duration-500 hover:border-primary/20 hover:shadow-xl">
                {cover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={cover}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="block aspect-[4/3] w-full object-cover transition-transform duration-700 sm:group-hover:scale-105"
                    />
                ) : (
                    <div className="flex aspect-[4/3] w-full items-center justify-center bg-muted/50" aria-hidden="true">
                        <CalendarBlankIcon className="h-10 w-10 text-muted-foreground/30" />
                    </div>
                )}

                <div className="flex flex-1 flex-col gap-3 p-4 sm:p-5">
                    <span className="w-fit rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-primary">
                        Seminário
                    </span>
                    <h3 className="line-clamp-2 text-xl font-bold text-foreground transition-colors duration-300 group-hover:text-primary sm:text-2xl">
                        {seminario.title}
                    </h3>

                    <ul className="space-y-1.5 text-sm font-medium text-muted-foreground sm:text-base">
                        <li className="flex items-center gap-2">
                            <CalendarBlankIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="capitalize">{data}</span>
                        </li>
                        <li className="flex items-center gap-2">
                            <ClockIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Início às {hora}</span>
                        </li>
                        <li className="flex items-center gap-2">
                            <MapPinIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span className="truncate">{local}</span>
                        </li>
                    </ul>

                    <p className="mt-auto pt-2 text-base font-bold text-foreground">
                        {aPartirDe !== null ? (
                            <>
                                {temVariosPrecos && <span className="text-sm font-medium text-muted-foreground">a partir de </span>}
                                {formatBRL(aPartirDe)}
                            </>
                        ) : (
                            <span className="text-sm font-medium text-muted-foreground">Valor a definir</span>
                        )}
                    </p>
                    <span className="inline-flex h-10 w-full items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground shadow-lg shadow-primary/20 sm:h-12">
                        Ver detalhes
                    </span>
                </div>
            </article>
        </Link>
    );
}
