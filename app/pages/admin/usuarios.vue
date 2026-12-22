<script setup lang="ts">
import type { MemberView } from "~~/server/repositories/member.repository";

definePageMeta({ layout: "admin", middleware: "admin" });

const toast = useToast();
const { askConfirm } = useConfirm();

const {
  data: members,
  pending,
  refresh,
  error: loadError,
} = useLazyAsyncData(
  "admin:members",
  () => adminFetch<MemberView[]>("/api/admin/members"),
  { server: false, default: () => [] as MemberView[] },
);

const email = ref("");
const inviting = ref(false);
const error = ref("");

/**
 * Link do último convite. Fica só na memória desta tela e some ao sair — link de
 * convite é credencial temporária; guardar seria criar uma senha em texto puro
 * com outro nome.
 */
const lastInvite = ref<{ email: string; link: string; enviado: boolean } | null>(null);
const copied = ref(false);

async function invite() {
  if (!email.value.trim()) {
    error.value = "Informe o e-mail da pessoa.";
    return;
  }
  inviting.value = true;
  error.value = "";
  lastInvite.value = null;
  try {
    const r = await adminFetch<{
      inviteLink: string | null;
      alreadyRegistered: boolean;
      alreadyMember: boolean;
      email: string;
      emailEnviado: boolean;
    }>("/api/admin/members", { method: "POST", body: { email: email.value } });

    if (r.alreadyMember) {
      toast.success(`${r.email} já tem acesso a este painel.`);
    } else if (r.alreadyRegistered) {
      // Sem link de propósito: ver a nota de segurança em inviteMember.
      toast.success(
        `${r.email} já tinha conta e foi adicionado. É só entrar pelo login normal, com a senha de sempre.`,
      );
    } else if (r.inviteLink) {
      // O e-mail é o caminho principal; o link na tela é o plano B para
      // quando ele cair no spam ou não sair.
      lastInvite.value = { email: r.email, link: r.inviteLink, enviado: r.emailEnviado };
      copied.value = false;
      if (r.emailEnviado) toast.success(`Convite enviado por e-mail para ${r.email}.`);
    }
    email.value = "";
    await Promise.all([refresh(), refreshNuxtData("admin:plano")]);
  } catch (e: unknown) {
    const err = e as { data?: { statusMessage?: string } };
    error.value = err?.data?.statusMessage || "Não foi possível convidar.";
  } finally {
    inviting.value = false;
  }
}

async function copyLink() {
  if (!lastInvite.value) return;
  try {
    await navigator.clipboard.writeText(lastInvite.value.link);
    copied.value = true;
  } catch {
    // Clipboard bloqueado (contexto inseguro, permissão negada): o link está na
    // tela e dá para selecionar à mão — não vale travar o fluxo por isso.
    toast.error("Não consegui copiar. Selecione o link e copie manualmente.");
  }
}

const PAPEL: Record<string, string> = { owner: "Responsável", admin: "Administrador" };
const souDono = computed(() => members.value.some((m) => m.voce && m.role === "owner"));
/** Só o owner remove, e nunca a si nem a outro owner — a mesma regra do servidor. */
const podeRemover = (m: MemberView) => souDono.value && !m.voce && m.role !== "owner";

async function revoke(m: MemberView) {
  const ok = await askConfirm({
    title: `Remover o acesso de ${m.email}?`,
    description:
      "A pessoa perde o acesso ao painel imediatamente. Os imóveis e contatos que ela cadastrou continuam.",
    confirmLabel: "Remover acesso",
    danger: true,
  });
  if (!ok) return;
  try {
    await adminFetch(`/api/admin/members/${m.id}`, { method: "DELETE" });
    toast.success("Acesso removido.");
    await Promise.all([refresh(), refreshNuxtData("admin:plano")]);
  } catch (e: unknown) {
    const err = e as { data?: { statusMessage?: string } };
    toast.error(err?.data?.statusMessage || "Não foi possível remover.");
  }
}

useHead({ title: "Usuários · Painel" });
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <h1>Usuários</h1>
        <p class="sub">
          Quem pode entrar no painel da imobiliária. Cada pessoa define a
          própria senha — você nunca precisa saber a senha de ninguém.
        </p>
      </div>
    </div>

    <AdminAvisoPlano recurso="usuarios" />

    <div class="admin-card">
      <h3 class="section-t">Convidar</h3>
      <div class="invite-row">
        <input
          v-model="email"
          class="admin-input"
          type="email"
          placeholder="email@imobiliaria.com.br"
          @keydown.enter.prevent="invite"
        />
        <button class="admin-btn" :disabled="inviting" @click="invite">
          {{ inviting ? "Enviando..." : "Enviar convite" }}
        </button>
      </div>
      <p v-if="error" class="err">{{ error }}</p>

      <div v-if="lastInvite" class="link-box">
        <p v-if="lastInvite.enviado" class="link-t">
          Enviamos o convite para <strong>{{ lastInvite.email }}</strong>. Se
          não chegar (confira o spam), mande este link para a pessoa:
        </p>
        <p v-else class="link-t">
          O e-mail do convite para <strong>{{ lastInvite.email }}</strong> não
          saiu. Mande este link para a pessoa:
        </p>
        <div class="link-row">
          <code class="link">{{ lastInvite.link }}</code>
          <button class="admin-btn sm" @click="copyLink">
            {{ copied ? "Copiado ✓" : "Copiar" }}
          </button>
        </div>
        <p class="link-warn">
          Este link dá acesso ao painel — mande só para a pessoa certa. Pode ir
          pelo WhatsApp: a prévia do link não gasta o convite. Saindo desta tela
          ele não volta; se perder, a pessoa usa "Esqueci minha senha" no login.
        </p>
      </div>
    </div>

    <p v-if="pending" class="admin-card muted-block">Carregando...</p>
    <AdminLoadError v-else-if="loadError" what="os usuários" @retry="refresh()" />
    <div v-else class="admin-card list-card">
      <h3 class="section-t">Com acesso ({{ members.length }})</h3>
      <div v-for="m in members" :key="m.id" class="m-row">
        <div class="m-info">
          <strong>{{ m.email }}</strong>
          <span class="badge papel">{{ PAPEL[m.role] ?? m.role }}</span>
          <span v-if="m.voce" class="badge">Você</span>
          <span v-if="m.pending" class="badge">Convite pendente</span>
        </div>
        <button v-if="podeRemover(m)" class="admin-btn danger-ghost sm" @click="revoke(m)">Remover</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.invite-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.invite-row .admin-input {
  flex: 1;
  min-width: 240px;
}
.err {
  color: #b91c1c;
  font-size: var(--fs-label);
  margin: 8px 0 0;
}
.link-box {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: var(--r-md);
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
}
.link-t {
  margin: 0 0 8px;
  font-size: var(--fs-ui);
  color: #065f46;
}
.link-row {
  display: flex;
  gap: 8px;
  align-items: center;
  flex-wrap: wrap;
}
.link {
  flex: 1;
  min-width: 220px;
  /* Link longo não pode esticar a página; quebra em qualquer ponto. */
  overflow-wrap: anywhere;
  font-size: var(--fs-caption);
  background: var(--paper);
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
  padding: 8px 10px;
}
.link-warn {
  margin: 10px 0 0;
  font-size: var(--fs-caption);
  color: #92400e;
}
.list-card {
  margin-top: 16px;
}
.m-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 0;
  border-top: 1px solid var(--line);
}
.m-row:first-of-type {
  border-top: none;
}
.m-info {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}
.m-info strong {
  overflow-wrap: anywhere;
}
.badge {
  padding: 2px 8px;
  border-radius: var(--r-pill);
  font-size: var(--fs-caption);
  font-weight: 700;
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
}
/* Papel é informação, não alerta: neutro, para o "Convite pendente" continuar chamando atenção. */
.badge.papel {
  background: var(--surface);
  border-color: var(--line);
  color: var(--ink-soft);
}
</style>
