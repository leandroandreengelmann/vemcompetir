import { createAdminClient } from '@/lib/supabase/admin';
import { decrypt } from '@/lib/crypto';

export interface SeminarioAsaasConfig {
    apiKey: string;
    baseUrl: string;
    /** true = a academia usa a própria chave do Asaas (sem split, dinheiro direto p/ ela). */
    isOwnAccount: boolean;
}

/**
 * Resolve a chave do Asaas do organizador do seminário.
 * Mesma regra do pagamento de campeonato (cópia independente, para o módulo de
 * seminários não depender de — nem alterar — o fluxo de campeonatos):
 *  1) academia com API própria ativa -> a chave dela;
 *  2) senão -> a chave global da plataforma (com split para a academia).
 */
export async function resolveSeminarioAsaasConfig(
    organizerTenantId: string
): Promise<SeminarioAsaasConfig | null> {
    const admin = createAdminClient();

    const { data: settings } = await admin
        .from('asaas_settings')
        .select('environment, api_key_encrypted, api_key_iv, is_enabled')
        .eq('is_enabled', true)
        .single();

    const baseUrl = settings?.environment === 'production'
        ? 'https://api.asaas.com'
        : 'https://api-sandbox.asaas.com';

    const { data: tenant } = await admin
        .from('tenants')
        .select('use_own_asaas_api, asaas_api_key_encrypted, asaas_api_key_iv')
        .eq('id', organizerTenantId)
        .single();

    if (tenant?.use_own_asaas_api && tenant.asaas_api_key_encrypted && tenant.asaas_api_key_iv) {
        return {
            apiKey: decrypt(tenant.asaas_api_key_encrypted, tenant.asaas_api_key_iv),
            baseUrl,
            isOwnAccount: true,
        };
    }

    if (!settings) return null;

    return {
        apiKey: decrypt(settings.api_key_encrypted, settings.api_key_iv),
        baseUrl,
        isOwnAccount: false,
    };
}
