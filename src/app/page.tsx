import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { PublicHeader } from "@/components/layout/PublicHeader";
import { getPublishedEvents } from "./eventos/_data/events";
import { EventCard } from "./eventos/_components/event-card";
import { PublicFooter } from "@/components/layout/PublicFooter";
import { HeroBanners } from "@/components/home/HeroBanners";
import { getHeroBannersForHome } from "@/lib/dal/hero-banners";
import { heroBannerImageUrl } from "@/lib/hero-banners";
import { Sponsors } from "@/components/home/Sponsors";
import { getSponsorsForHome } from "@/lib/dal/sponsors";
import { ProductsCarousel } from "@/components/home/ProductsCarousel";
import { getStoreProductsForHome } from "@/lib/dal/store-home";
import { getPublishedSeminarios } from "@/lib/seminarios/data";
import { SeminarioCard } from "./seminarios/_components/seminario-card";

export const revalidate = 60;

export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single();

    const activeRole = profile?.role || user.user_metadata?.role;

    if (activeRole) {
      const roleRoutes: Record<string, string> = {
        admin_geral: '/admin/dashboard',
        'academia/equipe': '/academia-equipe/dashboard',
        academia: '/academia-equipe/dashboard',
        organizador: '/organizador/dashboard',
        atleta: '/atleta/dashboard'
      };

      const targetRoute = roleRoutes[activeRole as string];
      if (targetRoute) {
        redirect(targetRoute);
      }
    }
  }

  const [events, heroData, sponsorsData, storeProducts, seminarios] = await Promise.all([
    getPublishedEvents(),
    getHeroBannersForHome(),
    getSponsorsForHome(),
    getStoreProductsForHome(),
    // Se a consulta de seminários falhar, a home de campeonatos continua normal.
    getPublishedSeminarios().catch(() => []),
  ]);

  return (
    <div className="min-h-screen bg-background text-foreground font-sans flex flex-col">
      <PublicHeader />

      {heroData.banners.length > 0 ? (
        <HeroBanners
          intervalSeconds={heroData.intervalSeconds}
          banners={heroData.banners.map((b) => ({
            id: b.id,
            title: b.title,
            subtitle: b.subtitle,
            imageUrl: heroBannerImageUrl(b.image_path),
            imageUrlMobile: b.image_path_mobile ? heroBannerImageUrl(b.image_path_mobile) : null,
            linkUrl: b.link_url,
            overlayStyle: b.overlay_style,
          }))}
        />
      ) : (
        /* Hero Section (fallback padrão quando os banners estão desativados ou vazios) */
        <section className="bg-primary text-primary-foreground pt-[calc(4rem+1.5rem)] pb-10 sm:pt-[calc(var(--header-height,90px)+4rem)] sm:pb-20 md:pb-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="max-w-3xl space-y-3 sm:space-y-6">
              <p className="text-[10px] sm:text-xs font-black uppercase tracking-[0.25em] sm:tracking-[0.3em] text-primary-foreground/40">
                Próximos Eventos
              </p>
              <h1 className="text-2xl sm:text-4xl md:text-5xl font-bold tracking-tight sm:tracking-tighter leading-tight sm:leading-[1.05]">
                Encontre sua próxima competição.
              </h1>
              <p className="text-sm sm:text-lg text-primary-foreground/50 max-w-xl leading-relaxed">
                Confira as próximas competições e garanta sua inscrição nos maiores eventos de combate da região.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Events Grid */}
      <main className="flex-1 max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-16 md:py-24 w-full">
        {events.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 sm:py-20 text-center border-2 border-dashed border-muted rounded-[7px]">
            <p className="text-sm sm:text-base text-muted-foreground font-medium">Nenhum evento publicado no momento.</p>
            <p className="text-caption text-muted-foreground/60 mt-1">Fique de olho, novas competições surgem em breve!</p>
          </div>
        ) : events.length === 1 ? (
          <div className="flex justify-center">
            <div className="w-full max-w-xs sm:max-w-sm">
              <EventCard event={events[0]} />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap justify-center gap-4 sm:gap-6 lg:gap-8">
            {events.map((event) => (
              <div key={event.id} className="w-full sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1.333rem)]">
                <EventCard event={event} />
              </div>
            ))}
          </div>
        )}

        {seminarios.length > 0 && (
          <section aria-labelledby="seminarios-titulo" className="mt-12 sm:mt-20">
            <h2 id="seminarios-titulo" className="mb-6 text-center text-2xl font-bold tracking-tight sm:mb-10 sm:text-4xl">
              Seminários
            </h2>
            <ul className="flex flex-wrap justify-center gap-4 sm:gap-6 lg:gap-8">
              {seminarios.map((seminario) => (
                <li key={seminario.id} className="w-full sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1.333rem)]">
                  <SeminarioCard seminario={seminario} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <ProductsCarousel products={storeProducts} />

      <Sponsors title={sponsorsData.title} sponsors={sponsorsData.sponsors} />

      <PublicFooter />
    </div>
  );
}
