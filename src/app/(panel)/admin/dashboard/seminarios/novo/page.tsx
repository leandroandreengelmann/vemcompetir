import { redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import SeminarioForm from '../components/seminario-form';

export default async function AdminNovoSeminarioPage() {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) redirect('/login');
    const { data: me } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    if (me?.role !== 'admin_geral') redirect('/login');

    const { data: academias } = await createAdminClient()
        .from('profiles')
        .select('id, full_name, gym_name, tenant_id')
        .eq('role', 'academia/equipe')
        .not('tenant_id', 'is', null);

    return <SeminarioForm academies={academias ?? []} />;
}
