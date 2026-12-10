// Cliente REST: os tokens ficam somente na memória desta aba.
export function createCloud(config, request = fetch) {
  const url = config.url.replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) || !config.publishableKey) {
    throw new Error('Configure a URL e a chave pública do Supabase em config.js. Consulte SUPABASE.md.');
  }
  const key = config.publishableKey;
  if (key.startsWith('sb_secret_')) throw new Error('Use somente a chave pública do Supabase.');
  if (key.startsWith('eyJ')) {
    try { if (JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role !== 'anon') throw new Error(); }
    catch { throw new Error('Use somente a chave anon pública ou publishable do Supabase.'); }
  }
  let session = null;
  let refreshPending = null;
  async function call(path, {method = 'GET', body, authenticated = false, headers = {}} = {}) {
    if (authenticated && !session) throw new Error('Entre na sua conta para continuar.');
    if (authenticated && session.expires_at < Date.now() + 30000) {
      refreshPending ||= call('/auth/v1/token?grant_type=refresh_token', {method:'POST', body:{refresh_token:session.refresh_token}})
        .then(setSession).catch(error => { session = null; throw error; }).finally(() => { refreshPending = null; });
      await refreshPending;
    }
    let response;
    try {
      response = await request(`${url}${path}`, {
        method,
        headers:{apikey:key, ...(authenticated ? {Authorization:`Bearer ${session.access_token}`} : {}), 'Content-Type':'application/json', ...headers},
        ...(body !== undefined ? {body:JSON.stringify(body)} : {}),
      });
    } catch { throw new Error('Não foi possível conectar. Verifique a internet e tente novamente.'); }
    const text = await response.text();
    let result;
    try { result = text ? JSON.parse(text) : null; } catch { throw new Error('Resposta inesperada do serviço.'); }
    if (!response.ok) {
      if (response.status === 401 && authenticated) { session = null; throw new Error('Sessão expirada. Entre novamente.'); }
      if (response.status === 429) throw Object.assign(new Error(result?.error_code === 'over_email_send_rate_limit' ? 'O limite de envio de e-mails foi atingido. Aguarde e tente novamente; se persistir, entre em contato com o suporte.' : 'Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.'), {code:result?.error_code || 'rate_limited'});
      if (path.includes('/auth/')) {
        if (result?.error_code === 'invalid_credentials' && path.includes('grant_type=password')) throw Object.assign(new Error('E-mail ou senha incorretos.'), {code:'invalid_credentials'});
        if (result?.error_code === 'email_not_confirmed') throw Object.assign(new Error('Confirme seu e-mail antes de entrar. Use “Reenviar confirmação de e-mail” se precisar de outro link.'), {code:'email_not_confirmed'});
        if (result?.error_code === 'email_address_not_authorized') throw Object.assign(new Error('O envio de e-mails ainda não está disponível para este endereço. Entre em contato com o suporte da Zelowy Money.'), {code:'email_address_not_authorized'});
        if (result?.error_code === 'email_address_invalid') throw new Error('Confira o endereço de e-mail informado.');
        if (result?.error_code === 'weak_password') throw new Error('Escolha uma senha mais forte, com pelo menos 8 caracteres.');
        if (result?.error_code === 'same_password') throw new Error('Escolha uma senha diferente da senha atual.');
        if (response.status >= 500 && /\/auth\/v1\/(signup|recover|resend)/.test(path)) throw Object.assign(new Error('Não foi possível solicitar o e-mail agora. Tente novamente mais tarde; se persistir, entre em contato com o suporte.'), {code:'email_send_failed'});
        throw new Error('Não foi possível concluir. Confira e-mail, senha e confirmação de e-mail.');
      }
      if(result?.code==='P0001'&&result?.message==='Desfaça os pagamentos desta compra antes de recalcular as parcelas')throw new Error(result.message);
      throw new Error('Não foi possível salvar ou carregar os dados. Confira a configuração do banco e tente novamente.');
    }
    return result;
  }
  function emailRedirect(value) {
    let target;
    try { target = new URL(value); } catch { throw new Error('O endereço de retorno da autenticação não foi configurado.'); }
    if (target.protocol !== 'https:' || target.username || target.password || /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(target.hostname)) throw new Error('Configure um endereço HTTPS público para retornar à Zelowy Money.');
    target.hash = '';
    return encodeURIComponent(target.href);
  }
  function setSession(data) {
    if (!data?.access_token || !data?.refresh_token || !data?.user?.id) throw new Error('Sessão inválida. Entre novamente.');
    session = {...data, expires_at:Date.now() + Number(data.expires_in || 3600) * 1000};
    return session.user;
  }
  function requireUser() { if (!session) throw new Error('Entre na sua conta para continuar.'); return session.user.id; }
  function fields(e) { return {id:e.id,description:e.description,type:e.type,amount:e.amount,category:e.category,date:e.date,...(e.credit?{credit:e.credit}:{}),...(e.recurring_id?{recurring_id:e.recurring_id,recurring_date:e.recurring_date}:{}),...(e.payment_status!==undefined?{payment_status:e.payment_status,settled_date:e.settled_date??null,settled_amount:e.settled_amount??null}:{})}; }
  function goalFields(g) { return {title:g.title,kind:g.kind,target_amount:g.target_amount,saved_amount:g.saved_amount,start_month:g.start_month,end_month:g.end_month,category:g.category,description_filter:g.description_filter}; }
  return {
    get user() { return session?.user || null; },
    async login(email,password) { return setSession(await call('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}})); },
    async signup(email,password,redirect) {
      const data = await call(`/auth/v1/signup?redirect_to=${emailRedirect(redirect)}`,{method:'POST',body:{email,password}});
      if (data?.access_token) return setSession(data);
      return null;
    },
    async recover(email,redirect) { await call(`/auth/v1/recover?redirect_to=${emailRedirect(redirect)}`,{method:'POST',body:{email}}); },
    async resendConfirmation(email,redirect) {
      await call(`/auth/v1/resend?redirect_to=${emailRedirect(redirect)}`,{method:'POST',body:{type:'signup',email}});
    },
    async acceptLink(hash) {
      const params = new URLSearchParams(hash.replace(/^#/,''));
      if (!params.get('access_token')) throw new Error('Link inválido ou expirado. Solicite outro.');
      const access = params.get('access_token');
      // Confirma o usuário com o servidor antes de aceitar o token recebido.
      const response = await request(`${url}/auth/v1/user`,{headers:{apikey:key,Authorization:`Bearer ${access}`}});
      if (!response.ok) throw new Error('Link inválido ou expirado. Solicite outro.');
      return setSession({access_token:access,refresh_token:params.get('refresh_token'),expires_in:params.get('expires_in'),user:await response.json()});
    },
    async updatePassword(password) { await call('/auth/v1/user',{method:'PUT',body:{password},authenticated:true}); },
    async logout() {
      try { if (session) await call('/auth/v1/logout',{method:'POST',authenticated:true}); }
      finally { session = null; }
    },
    async exportAccountBackup() {
      requireUser();
      return call('/rest/v1/rpc/export_account_backup',{method:'POST',authenticated:true,body:{}});
    },
    async restoreAccountBackup(backup) {
      requireUser();
      const data=await call('/rest/v1/rpc/restore_account_backup',{method:'POST',authenticated:true,body:{p_backup:backup}});
      if(!data||!['entries_added','goals_added','entries_skipped','goals_skipped'].every(k=>Number.isInteger(data[k])&&data[k]>=0))throw new Error('Não foi possível confirmar a restauração. Atualize os registros antes de repetir.');
      return data;
    },
    async setEntryPayment(id,status,date=null,amount=null) {
      requireUser();
      const data=await call('/rest/v1/rpc/set_entry_payment',{method:'POST',authenticated:true,body:{p_id:id,p_status:status,p_date:date,p_amount:amount}});
      const row=Array.isArray(data)&&data.length===1?data[0]:data;
      if(!row?.id)throw new Error('Não foi possível confirmar a atualização. Atualize os registros antes de repetir.');
      return row;
    },
    async listRecurring() {
      const user=requireUser(),all=[];
      for(let offset=0;;offset+=500){
        const batch=await call('/rest/v1/recurring_expenses?select=id,description,amount,category,frequency,start_date,end_date,active,next_index&user_id=eq.'+encodeURIComponent(user)+'&order=id.asc&limit=500&offset='+offset,{authenticated:true});
        if(!Array.isArray(batch))throw new Error('Não foi possível carregar as recorrências.');
        all.push(...batch);if(batch.length<500)return all;
      }
    },
    async saveRecurring(rule,editing=false) {
      requireUser();
      const {id,description,amount,category,frequency,start_date,end_date,active}=rule;
      const data=await call('/rest/v1/rpc/save_recurring_expense',{method:'POST',authenticated:true,body:{p_rule:{id,description,amount,category,frequency,start_date,end_date,active},p_edit:editing}});
      const row=Array.isArray(data)&&data.length===1?data[0]:data;
      if(!row?.id)throw new Error('Não foi possível confirmar a recorrência. Atualize os registros.');
      return row;
    },
    async generateRecurring() {
      requireUser();
      const data=await call('/rest/v1/rpc/generate_recurring_expenses',{method:'POST',authenticated:true,body:{}});
      if(!data||!Number.isInteger(data.generated)||data.generated<0||typeof data.remaining!=='boolean')throw new Error('Não foi possível confirmar a geração das recorrências.');
      return data;
    },
    async listGoals() {
      const user = requireUser();
      const all = [];
      for (let offset=0;;offset+=500) {
        const batch = await call(`/rest/v1/goals?select=id,title,kind,target_amount,saved_amount,start_month,end_month,category,description_filter&user_id=eq.${encodeURIComponent(user)}&order=end_month.asc,id.asc&limit=500&offset=${offset}`,{authenticated:true});
        if (!Array.isArray(batch)) throw new Error('Resposta inválida das metas.');
        all.push(...batch);
        if (batch.length < 500) return all;
      }
    },
    async saveGoal(goal, editing = false) {
      const user = requireUser();
      const path = editing ? `/rest/v1/goals?id=eq.${encodeURIComponent(goal.id)}&user_id=eq.${encodeURIComponent(user)}` : '/rest/v1/goals';
      const data = await call(path,{method:editing?'PATCH':'POST',authenticated:true,headers:{Prefer:'return=representation'},body:editing?goalFields(goal):{...goalFields(goal),id:goal.id,user_id:user}});
      if (!Array.isArray(data) || data.length !== 1) throw new Error('Meta não encontrada. Atualize os registros.');
      return data[0];
    },
    async removeGoal(id) {
      const user = requireUser();
      const data = await call(`/rest/v1/goals?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(user)}`,{method:'DELETE',authenticated:true,headers:{Prefer:'return=representation'}});
      if (!data?.length) throw new Error('Meta não encontrada. Atualize os registros.');
    },
    async list() {
      const user = requireUser();
      const all = [];
      for (let offset=0;;offset+=500) {
        const batch = await call(`/rest/v1/entries?select=*&user_id=eq.${encodeURIComponent(user)}&order=date.desc,id.asc&limit=500&offset=${offset}`,{authenticated:true});
        if (!Array.isArray(batch)) throw new Error('Resposta inválida do banco.');
        all.push(...batch);
        if (batch.length < 500) return all;
      }
    },
    async insert(entries) {
      const user = requireUser();
      return call('/rest/v1/entries',{method:'POST',authenticated:true,headers:{Prefer:'return=representation'},body:entries.map(e=>({...fields(e),user_id:user}))});
    },
    async update(entry) {
      const user = requireUser();
      const {id, ...changes} = fields(entry);
      const updated = await call(`/rest/v1/entries?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(user)}`,{method:'PATCH',authenticated:true,headers:{Prefer:'return=representation'},body:changes});
      if (!Array.isArray(updated) || updated.length !== 1) throw new Error('Registro não encontrado. Atualize a lista.');
      return updated[0];
    },
    async saveCreditPurchase(purchaseId, entries, replace = false) {
      requireUser();
      const data=await call('/rest/v1/rpc/save_credit_purchase',{method:'POST',authenticated:true,body:{p_purchase_id:purchaseId,p_entries:entries.map(fields),p_replace:replace}});
      if(!Array.isArray(data)||data.length!==entries.length)throw new Error('Resposta inválida ao salvar as parcelas. Atualize os registros antes de repetir.');
      return data;
    },
    async removeCreditPurchase(purchaseId) {
      const user=requireUser();
      const data=await call('/rest/v1/entries?credit->>purchase_id=eq.'+encodeURIComponent(purchaseId)+'&user_id=eq.'+encodeURIComponent(user),{method:'DELETE',authenticated:true,headers:{Prefer:'return=representation'}});
      if(!data?.length)throw new Error('Compra não encontrada. Atualize os registros.');
    },
    async remove(id) {
      const user = requireUser();
      const removed = await call(`/rest/v1/entries?id=eq.${encodeURIComponent(id)}&user_id=eq.${encodeURIComponent(user)}`,{method:'DELETE',authenticated:true,headers:{Prefer:'return=representation'}});
      if (!removed?.length) throw new Error('Registro não encontrado. Atualize a lista.');
    },
  };
}
