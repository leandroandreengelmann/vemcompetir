import Link from 'next/link';
import { redirect } from 'next/navigation';
import { PlusIcon, PencilSimpleIcon } from '@phosphor-icons/react/dist/ssr';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatSeminarioDate } from '@/lib/seminarios/urls';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, { label: string; variant: 'success' | 'secondary' | 'outline' }> = {
    publicado: { label: 'Publicado', variant: 'success' },
    rascunho: { label: 'Rascunho', variant: 'secondary' },
    encerrado: { label: 'Encerrado', variant: 'outline' },
};

export default async function AdminSeminariosPage() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect('/login');
    const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    if (me?.role !== 'admin_geral') redirect('/login');

    const admin = createAdminClient();
    const [{ data: seminarios }, { data: academias }, { data: inscricoes }] = await Promise.all([
        admin.from('seminarios')
            .select('id, title, tenant_id, event_date, status, max_total, inscricoes_encerradas, ingressos:seminario_ingressos(vagas, ativo)')
            .order('event_date', { ascending: false }),
        admin.from('profiles').select('gym_name, full_name, tenant_id').eq('role', 'academia/equipe'),
        admin.from('seminario_inscricoes').select('seminario_id').eq('status', 'pago'),
    ]);

    const nomeAcademia = new Map<string, string>();
    academias?.forEach((a) => { if (a.tenant_id && !nomeAcademia.has(a.tenant_id)) nomeAcademia.set(a.tenant_id, a.gym_name || a.full_name); });
    const pagos = new Map<string, number>();
    inscricoes?.forEach((i) => pagos.set(i.seminario_id, (pagos.get(i.seminario_id) ?? 0) + 1));

    return (
        <div className="mx-auto w-full max-w-6xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-panel-lg font-bold">Seminários</h1>
                    <p className="text-base text-muted-foreground">Crie seminários para as academias e acompanhe as inscrições.</p>
                </div>
                <Button asChild size="lg">
                    <Link href="/admin/dashboard/seminarios/novo"><PlusIcon weight="bold" /> Novo seminário</Link>
                </Button>
            </div>

            <Card>
                <CardContent className="p-0">
                    {!seminarios || seminarios.length === 0 ? (
                        <p className="p-10 text-center text-muted-foreground">Nenhum seminário criado ainda.</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Seminário</TableHead>
                                    <TableHead>Academia</TableHead>
                                    <TableHead>Data</TableHead>
                                    <TableHead>Status</TableHead>
                                    <TableHead className="text-right">Inscritos</TableHead>
                                    <TableHead><span className="sr-only">Ações</span></TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {seminarios.map((s: any) => {
                                    const st = STATUS[s.status] ?? STATUS.rascunho;
                                    const { data, hora } = formatSeminarioDate(s.event_date);
                                    const ativos = (s.ingressos ?? []).filter((i: any) => i.ativo);
                                    const somaVagas = ativos.length > 0 && ativos.every((i: any) => i.vagas !== null)
                                        ? ativos.reduce((t: number, i: any) => t + i.vagas, 0) : null;
                                    const limite = s.max_total !== null && somaVagas !== null ? Math.min(s.max_total, somaVagas) : (s.max_total ?? somaVagas);
                                    return (
                                        <TableRow key={s.id}>
                                            <TableCell className="font-semibold">{s.title}</TableCell>
                                            <TableCell>{nomeAcademia.get(s.tenant_id) ?? '—'}</TableCell>
                                            <TableCell className="whitespace-nowrap capitalize">{data.replace(/^\S+,\s*/, '')} · {hora}</TableCell>
                                            <TableCell>
                                                <Badge variant={st.variant}>{st.label}</Badge>
                                                {s.status === 'publicado' && s.inscricoes_encerradas && <Badge variant="warning" className="ml-1">Inscrições encerradas</Badge>}
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">{pagos.get(s.id) ?? 0}{limite !== null ? ` / ${limite}` : ''}</TableCell>
                                            <TableCell className="text-right">
                                                <Button asChild variant="outline" size="sm">
                                                    <Link href={`/admin/dashboard/seminarios/${s.id}/editar`}><PencilSimpleIcon /> Abrir</Link>
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
