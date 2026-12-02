'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { confirmAsync } from '@/components/panel/ConfirmDialog';
import { showToast } from '@/lib/toast';
import {
    deleteSeminarioAction,
    setSeminarioInscricoesEncerradasAction,
    setSeminarioStatusAction,
} from '../actions';

interface Props {
    id: string;
    status: 'rascunho' | 'publicado' | 'encerrado';
    inscricoesEncerradas: boolean;
    temInscricoes: boolean;
}

/** Publicar, encerrar inscrições e excluir — cada ação confirma antes. */
export function SeminarioControles({ id, status, inscricoesEncerradas, temInscricoes }: Props) {
    const router = useRouter();
    const [busy, setBusy] = useState(false);

    async function executar(
        confirmacao: { title: string; description: string; confirmLabel: string; variant?: 'default' | 'destructive' },
        acao: () => Promise<{ error: string } | { success: true }>,
        sucesso: string,
        depois?: () => void
    ) {
        if (busy) return;
        const ok = await confirmAsync({ variant: 'default', ...confirmacao });
        if (!ok) return;
        setBusy(true);
        const res = await acao();
        setBusy(false);
        if ('error' in res) {
            showToast.error(res.error);
            return;
        }
        showToast.success(sucesso);
        if (depois) depois();
        else router.refresh();
    }

    return (
        <div className="flex flex-wrap items-center gap-3">
            {status !== 'publicado' ? (
                <Button type="button" disabled={busy} onClick={() => executar(
                    { title: 'Publicar seminário?', description: 'Ele aparecerá na página inicial e as pessoas poderão se inscrever.', confirmLabel: 'Publicar' },
                    () => setSeminarioStatusAction(id, 'publicado'), 'Seminário publicado.')}>
                    Publicar
                </Button>
            ) : (
                <>
                    <Button type="button" variant="outline" disabled={busy} asChild={false} onClick={() => executar(
                        { title: 'Despublicar seminário?', description: 'Ele sai da página inicial. Quem já pagou continua inscrito.', confirmLabel: 'Despublicar' },
                        () => setSeminarioStatusAction(id, 'rascunho'), 'Seminário despublicado.')}>
                        Despublicar
                    </Button>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => executar(
                        inscricoesEncerradas
                            ? { title: 'Reabrir inscrições?', description: 'As pessoas poderão voltar a se inscrever.', confirmLabel: 'Reabrir' }
                            : { title: 'Encerrar inscrições?', description: 'Ninguém mais consegue se inscrever. Quem já pagou continua inscrito.', confirmLabel: 'Encerrar' },
                        () => setSeminarioInscricoesEncerradasAction(id, !inscricoesEncerradas),
                        inscricoesEncerradas ? 'Inscrições reabertas.' : 'Inscrições encerradas.')}>
                        {inscricoesEncerradas ? 'Reabrir inscrições' : 'Encerrar inscrições'}
                    </Button>
                </>
            )}
            {status === 'publicado' && (
                <Link href={`/seminarios/${id}`} target="_blank" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
                    Ver página pública
                </Link>
            )}
            <Button type="button" variant="destructive" disabled={busy || temInscricoes} className="ml-auto"
                title={temInscricoes ? 'Seminário com inscrições não pode ser excluído' : undefined}
                onClick={() => executar(
                    { title: 'Excluir seminário?', description: 'Essa ação não pode ser desfeita.', confirmLabel: 'Excluir', variant: 'destructive' },
                    () => deleteSeminarioAction(id), 'Seminário excluído.',
                    () => { router.push('/admin/dashboard/seminarios'); router.refresh(); })}>
                Excluir
            </Button>
        </div>
    );
}
