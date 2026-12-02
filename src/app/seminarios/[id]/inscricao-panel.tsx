'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { formatBRL } from '@/lib/seminarios/urls';

type Estado = 'carregando' | 'livre' | 'pix' | 'pago';

interface Pix {
    value: number;
    qr: string | null;
    payload: string | null;
    expiration: string | null;
}

export interface InscricaoPanelProps {
    seminarioId: string;
    /** O servidor decide o que mostrar; aqui só interação. */
    modo: 'visitante' | 'sem_permissao' | 'perfil_incompleto' | 'encerrado' | 'esgotado' | 'ok';
    meuIngresso: { nome: string; price: number; restantes: number | null } | null;
}

export function InscricaoPanel({ seminarioId, modo, meuIngresso }: InscricaoPanelProps) {
    const [estado, setEstado] = useState<Estado>(modo === 'ok' ? 'carregando' : 'livre');
    const [pix, setPix] = useState<Pix | null>(null);
    const [erro, setErro] = useState<string | null>(null);
    const [enviando, setEnviando] = useState(false);
    const [copiado, setCopiado] = useState(false);
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);

    const consultar = useCallback(async () => {
        const res = await fetch(`/api/seminarios/${seminarioId}/status`, { cache: 'no-store' });
        if (!res.ok) return null;
        return res.json();
    }, [seminarioId]);

    // Ao abrir: já inscrito? PIX pendente?
    useEffect(() => {
        if (modo !== 'ok' && modo !== 'esgotado' && modo !== 'encerrado') return;
        let ativo = true;
        consultar().then((s) => {
            if (!ativo || !s) { if (ativo) setEstado('livre'); return; }
            if (s.status === 'pago') setEstado('pago');
            else if (s.status === 'aguardando_pagamento') {
                setPix({ value: s.value, qr: s.pix_qr_code, payload: s.pix_payload, expiration: s.pix_expiration });
                setEstado('pix');
            } else setEstado('livre');
        }).catch(() => ativo && setEstado('livre'));
        return () => { ativo = false; };
    }, [modo, consultar]);

    // Com o PIX na tela, confere o pagamento a cada 5 s
    useEffect(() => {
        if (estado !== 'pix') return;
        timer.current = setInterval(async () => {
            const s = await consultar().catch(() => null);
            if (s?.status === 'pago') setEstado('pago');
            else if (s && s.status === null) setEstado('livre'); // PIX venceu/cancelado
        }, 5000);
        return () => { if (timer.current) clearInterval(timer.current); };
    }, [estado, consultar]);

    async function inscrever(e: React.FormEvent) {
        e.preventDefault();
        setErro(null);
        setEnviando(true);
        try {
            const res = await fetch('/api/seminarios/pagamento', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ seminario_id: seminarioId }),
            });
            const json = await res.json();
            if (res.status === 409 && json.status === 'pago') { setEstado('pago'); return; }
            if (!res.ok) { setErro(json.error ?? 'Não foi possível gerar o pagamento.'); return; }
            setPix({ value: json.value, qr: json.pix_qr_code, payload: json.pix_payload, expiration: json.pix_expiration });
            setEstado('pix');
        } catch {
            setErro('Falha de conexão. Verifique sua internet e tente novamente.');
        } finally {
            setEnviando(false);
        }
    }

    async function copiar() {
        if (!pix?.payload) return;
        try {
            await navigator.clipboard.writeText(pix.payload);
            setCopiado(true);
            setTimeout(() => setCopiado(false), 2500);
        } catch {
            setErro('Não foi possível copiar. Selecione o código e copie manualmente.');
        }
    }

    const caixa = 'rounded-2xl border border-border bg-white p-5 shadow-sm sm:p-6';

    if (estado === 'pago') {
        return (
            <section className={`${caixa} border-emerald-300 bg-emerald-50`} aria-live="polite">
                <h2 className="text-lg font-bold text-emerald-900">Inscrição confirmada ✓</h2>
                <p className="mt-1 text-sm font-medium text-emerald-800">
                    Recebemos o seu pagamento. Nos vemos no seminário!
                </p>
            </section>
        );
    }

    if (estado === 'pix' && pix) {
        return (
            <section className={caixa} aria-labelledby="pix-titulo">
                <h2 id="pix-titulo" className="text-lg font-bold">Pague {formatBRL(pix.value)} com PIX</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                    Sua vaga está reservada. Assim que o pagamento for confirmado, esta página avisa automaticamente.
                </p>
                {pix.qr && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={`data:image/png;base64,${pix.qr}`}
                        alt="QR Code do PIX para pagamento da inscrição"
                        width={224}
                        height={224}
                        className="mx-auto my-4 h-56 w-56"
                    />
                )}
                {pix.payload && (
                    <>
                        <label htmlFor="pix-copia-cola" className="text-sm font-semibold">PIX copia e cola</label>
                        <textarea
                            id="pix-copia-cola"
                            readOnly
                            value={pix.payload}
                            rows={3}
                            className="mt-1 w-full resize-none rounded-xl border border-input bg-muted/30 p-3 font-mono text-xs"
                            onFocus={(ev) => ev.currentTarget.select()}
                        />
                        <button
                            type="button"
                            onClick={copiar}
                            className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                        >
                            {copiado ? 'Código copiado ✓' : 'Copiar código PIX'}
                        </button>
                    </>
                )}
                {erro && <p role="alert" className="mt-3 text-sm font-semibold text-destructive">{erro}</p>}
                <p role="status" className="mt-4 text-xs text-muted-foreground">Aguardando confirmação do pagamento…</p>
            </section>
        );
    }

    // Estados sem ação de pagamento
    if (modo === 'encerrado') {
        return <section className={caixa}><p className="font-semibold">As inscrições deste seminário estão encerradas.</p></section>;
    }
    if (modo === 'esgotado') {
        return <section className={caixa}><p className="font-semibold">Vagas esgotadas para este seminário.</p></section>;
    }
    if (modo === 'visitante') {
        return (
            <section className={caixa}>
                <p className="text-sm text-muted-foreground">Para se inscrever você precisa ter uma conta no sistema.</p>
                <Link
                    href={`/login?next=${encodeURIComponent(`/seminarios/${seminarioId}`)}`}
                    className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                    Entrar ou criar conta para se inscrever
                </Link>
            </section>
        );
    }
    if (modo === 'sem_permissao') {
        return <section className={caixa}><p className="text-sm font-medium">Somente contas de participante (atleta) podem se inscrever em seminários.</p></section>;
    }
    if (modo === 'perfil_incompleto') {
        return (
            <section className={caixa}>
                <p className="text-sm font-medium">Informe o seu sexo no perfil para escolhermos o ingresso correto.</p>
                <Link href="/atleta/dashboard/perfil" className="mt-3 inline-flex h-12 w-full items-center justify-center rounded-full border border-input px-6 text-sm font-bold">
                    Completar perfil
                </Link>
            </section>
        );
    }

    // modo === 'ok' e ainda sem inscrição
    return (
        <form onSubmit={inscrever} className={caixa} aria-labelledby="insc-titulo">
            <h2 id="insc-titulo" className="text-lg font-bold">Sua inscrição</h2>
            {meuIngresso && (
                <p className="mt-2 text-sm text-muted-foreground">
                    Ingresso: <strong className="text-foreground">{meuIngresso.nome}</strong> —{' '}
                    <strong className="text-foreground">{formatBRL(meuIngresso.price)}</strong>
                    {meuIngresso.restantes !== null && meuIngresso.restantes <= 10 && (
                        <span className="ml-1 font-semibold text-amber-700">(restam {meuIngresso.restantes} vagas)</span>
                    )}
                </p>
            )}
            {erro && <p role="alert" className="mt-3 text-sm font-semibold text-destructive">{erro}</p>}
            <button
                type="submit"
                disabled={enviando || estado === 'carregando'}
                className="mt-4 inline-flex h-12 w-full items-center justify-center rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground shadow-lg shadow-primary/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
            >
                {enviando ? 'Gerando PIX…' : meuIngresso ? `Pagar ${formatBRL(meuIngresso.price)} com PIX` : 'Inscrever-se'}
            </button>
        </form>
    );
}
