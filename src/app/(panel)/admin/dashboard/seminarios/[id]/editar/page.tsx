import { notFound, redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatBRL } from '@/lib/seminarios/urls';
import SeminarioForm, { type SeminarioFormData } from '../../components/seminario-form';
import { SeminarioControles } from '../../components/seminario-controles';

export const dynamic = 'force-dynamic';

const STATUS_INSC: Record<string, { label: string; variant: 'success' | 'pending' | 'outline' }> = {
    pago: { label: 'Pago', variant: 'success' },
    aguardando_pagamento: { label: 'Aguardando PIX', variant: 'pending' },
    cancelado: { label: 'Cancelado', variant: 'outline' },
    expirado: { label: 'Expirado', variant: 'outline' },
};

export default async function AdminEditarSeminarioPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect('/login');
    const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    if (me?.role !== 'admin_geral') redirect('/login');

    const admin = createAdminClient();
    const { data: s } = await admin
        .from('seminarios')
        .select('*, ingressos:seminario_ingressos(id, sexo, price, vagas, ativo, nome)')
        .eq('id', id)
        .maybeSingle();
    if (!s) notFound();

    const [{ data: academias }, { data: inscricoes }] = await Promise.all([
        admin.from('profiles').select('id, full_name, gym_name, tenant_id').eq('role', 'academia/equipe').not('tenant_id', 'is', null),
        admin.from('seminario_inscricoes')
            .select('id, status, price, created_at, athlete:profiles!seminario_inscricoes_athlete_id_fkey(full_name, phone), ingresso:seminario_ingressos(nome)')
            .eq('seminario_id', id)
            .order('created_at', { ascending: false }),
    ]);

    const lista = (inscricoes ?? []) as any[];
    const pagos = lista.filter((i) => i.status === 'pago');
    const arrecadado = pagos.reduce((t, i) => t + Number(i.price), 0);
    const vivos = lista.filter((i) => i.status === 'pago' || i.status === 'aguardando_pagamento').length;

    const initial: SeminarioFormData = {
        ...s,
        ingressos: (s.ingressos ?? []).map((i: any) => ({ sexo: i.sexo, price: Number(i.price), vagas: i.vagas, ativo: i.ativo })),
    };

    return (
        <div className="mx-auto w-full max-w-4xl space-y-8">
            <Card>
                <CardHeader className="gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="text-panel-md">{s.title}</CardTitle>
                        <Badge variant={s.status === 'publicado' ? 'success' : s.status === 'encerrado' ? 'outline' : 'secondary'}>
                            {s.status === 'publicado' ? 'Publicado' : s.status === 'encerrado' ? 'Encerrado' : 'Rascunho'}
                        </Badge>
                    </div>
                    <SeminarioControles id={s.id} status={s.status} inscricoesEncerradas={s.inscricoes_encerradas} temInscricoes={vivos > 0} />
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-3">
                    <div><p className="text-sm text-muted-foreground">Inscrições pagas</p><p className="text-2xl font-bold tabular-nums">{pagos.length}</p></div>
                    <div><p className="text-sm text-muted-foreground">Aguardando PIX</p><p className="text-2xl font-bold tabular-nums">{vivos - pagos.length}</p></div>
                    <div><p className="text-sm text-muted-foreground">Arrecadado</p><p className="text-2xl font-bold tabular-nums">{formatBRL(arrecadado)}</p></div>
                </CardContent>
            </Card>

            <SeminarioForm academies={academias ?? []} initialData={initial} />

            <Card>
                <CardHeader><CardTitle className="text-panel-md">Inscritos</CardTitle></CardHeader>
                <CardContent className="p-0">
                    {lista.length === 0 ? (
                        <p className="p-8 text-center text-muted-foreground">Ninguém se inscreveu ainda.</p>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Participante</TableHead>
                                    <TableHead>Ingresso</TableHead>
                                    <TableHead className="text-right">Valor</TableHead>
                                    <TableHead>Situação</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {lista.map((i) => {
                                    const st = STATUS_INSC[i.status] ?? STATUS_INSC.cancelado;
                                    return (
                                        <TableRow key={i.id}>
                                            <TableCell>
                                                <span className="font-semibold">{i.athlete?.full_name ?? '—'}</span>
                                                {i.athlete?.phone && <span className="block text-xs text-muted-foreground">{i.athlete.phone}</span>}
                                            </TableCell>
                                            <TableCell>{i.ingresso?.nome ?? '—'}</TableCell>
                                            <TableCell className="text-right tabular-nums">{formatBRL(Number(i.price))}</TableCell>
                                            <TableCell><Badge variant={st.variant}>{st.label}</Badge></TableCell>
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
