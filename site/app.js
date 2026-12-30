// Portal do Aluno — Antonio Beltran de Ataide Miranda
// JS puro + supabase-js (CDN). Acesso às fichas é controlado no banco (RLS)
// e o arquivo em si só é entregue pelo Worker após conferir a liberação.
"use strict";

const cfg = window.PORTAL_CONFIG || {};
const configPendente =
  !cfg.SUPABASE_URL || cfg.SUPABASE_URL.includes("SEU-PROJETO") ||
  !cfg.SUPABASE_ANON_KEY || cfg.SUPABASE_ANON_KEY.includes("COLE_AQUI");

const sb = configPendente
  ? null
  : window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

const $ = (id) => document.getElementById(id);
const estado = {
  usuario: null,       // auth user
  perfil: null,        // linha em profiles
  fichas: [],          // scores visíveis para quem está logado (RLS filtra)
  alunos: [],          // só professor
  semanaEstudo: segundaDaSemana(new Date()),
  semanaRegistros: segundaDaSemana(new Date()),
  appCarregadoPara: null,
};

const ROTULOS_TIPO = {
  metodo: "Método", repertorio: "Repertório", estudo: "Estudo",
  documento: "Documento", excerto: "Excerto",
};

// ---------- utilidades ----------
function esc(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
function segundaDaSemana(data) {
  const d = new Date(data.getFullYear(), data.getMonth(), data.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda = início
  return d;
}
function isoLocal(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function fmtData(iso) {
  if (!iso) return "";
  const [a, m, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${m}/${a}`;
}
function fmtDataHora(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
function rotuloSemana(segunda) {
  const domingo = new Date(segunda); domingo.setDate(domingo.getDate() + 6);
  return `Semana de ${fmtData(isoLocal(segunda))} a ${fmtData(isoLocal(domingo))}`;
}
function aviso(texto, erro = false) {
  const el = $("aviso-geral");
  el.textContent = texto;
  el.className = erro ? "aviso aviso-erro" : "aviso";
  el.hidden = !texto;
}
function distintos(valores) {
  return [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

// ---------- abas / sobre público ----------
function mostrarAba(nome) {
  document.querySelectorAll(".aba").forEach((b) =>
    b.classList.toggle("ativa", b.dataset.aba === nome));
  ["partituras", "duvidas", "estudo", "sobre", "professor"].forEach((n) => {
    $("painel-" + n).hidden = n !== nome;
  });
}
document.querySelectorAll(".aba").forEach((b) =>
  b.addEventListener("click", () => mostrarAba(b.dataset.aba)));

function posicionarSobre(logado) {
  const sobre = $("painel-sobre");
  if (logado) {
    $("tela-app").appendChild(sobre);
    $("sobre-publico").hidden = true;
    const ativa = document.querySelector(".aba.ativa")?.dataset.aba;
    sobre.hidden = ativa !== "sobre";
  } else {
    $("sobre-publico").appendChild(sobre);
    $("sobre-publico").hidden = false;
    sobre.hidden = false;
  }
}

// ---------- autenticação ----------
async function iniciar() {
  if (configPendente) {
    $("aviso-config").hidden = false;
    posicionarSobre(false);
    return;
  }
  const { data } = await sb.auth.getSession();
  await aplicarSessao(data.session);
  sb.auth.onAuthStateChange((_evento, sessao) => { aplicarSessao(sessao); });
}

async function aplicarSessao(sessao) {
  if (!sessao?.user) {
    estado.usuario = null; estado.perfil = null; estado.appCarregadoPara = null;
    $("tela-app").hidden = true;
    $("area-usuario").hidden = true;
    $("tela-login").hidden = false;
    posicionarSobre(false);
    return;
  }
  if (estado.appCarregadoPara === sessao.user.id) return; // já carregado
  estado.usuario = sessao.user;
  $("tela-login").hidden = true;
  posicionarSobre(true);

  const { data: perfil, error } = await sb
    .from("profiles").select("*").eq("id", sessao.user.id).maybeSingle();
  if (error || !perfil) {
    aviso("Seu login existe, mas o perfil ainda não foi criado. Fale com o professor.", true);
    $("area-usuario").hidden = false;
    $("usuario-nome").textContent = sessao.user.email;
    return;
  }
  if (!perfil.active) {
    aviso("Seu acesso está desativado. Fale com o professor.", true);
    $("area-usuario").hidden = false;
    $("usuario-nome").textContent = perfil.name || sessao.user.email;
    return;
  }
  aviso("");
  estado.perfil = perfil;
  estado.appCarregadoPara = sessao.user.id;
  $("area-usuario").hidden = false;
  $("usuario-nome").textContent =
    perfil.name + (perfil.role === "teacher" ? " (professor)" : "");
  $("aba-professor").hidden = perfil.role !== "teacher";
  $("tela-app").hidden = false;
  mostrarAba("partituras");

  await carregarFichas();
  await carregarDuvidas();
  await carregarEstudo();
  if (perfil.role === "teacher") await carregarProfessor();
}

$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const erroEl = $("login-erro");
  erroEl.hidden = true;
  const { error } = await sb.auth.signInWithPassword({
    email: $("login-email").value.trim(),
    password: $("login-senha").value,
  });
  if (error) {
    erroEl.textContent = "Não consegui entrar: confira e-mail e senha.";
    erroEl.hidden = false;
  }
});
$("btn-sair").addEventListener("click", async () => { await sb.auth.signOut(); });
$("btn-esqueci").addEventListener("click", async () => {
  const email = $("login-email").value.trim() ||
    prompt("Digite seu e-mail para receber o link de redefinição de senha:");
  if (!email) return;
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.href,
  });
  aviso(error ? "Não consegui enviar o e-mail de redefinição."
              : "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.",
        !!error);
});
$("btn-trocar-senha").addEventListener("click", async () => {
  const nova = prompt("Nova senha (mínimo 8 caracteres):");
  if (!nova) return;
  if (nova.length < 8) { aviso("A senha precisa ter pelo menos 8 caracteres.", true); return; }
  const { error } = await sb.auth.updateUser({ password: nova });
  aviso(error ? "Não consegui trocar a senha." : "Senha trocada com sucesso.", !!error);
});

// ---------- partituras ----------
async function carregarFichas() {
  const { data, error } = await sb.from("scores").select("*")
    .order("title").range(0, 1999);
  if (error) { aviso("Erro ao carregar as partituras.", true); return; }
  estado.fichas = data || [];
  preencherSelect($("filtro-instrumento"), distintos(estado.fichas.map((f) => f.instrument)),
    "Todos os instrumentos");
  preencherSelect($("filtro-tipo"), distintos(estado.fichas.map((f) => f.type)),
    "Todos os tipos", (v) => ROTULOS_TIPO[v] || v);
  $("lista-instrumentos").innerHTML =
    distintos(estado.fichas.map((f) => f.instrument))
      .map((i) => `<option value="${esc(i)}">`).join("");
  renderizarFichas();
  preencherFichasLiberacao();
}
function preencherSelect(sel, valores, rotuloTodos, rotulo = (v) => v) {
  const atual = sel.value;
  sel.innerHTML = `<option value="">${esc(rotuloTodos)}</option>` +
    valores.map((v) => `<option value="${esc(v)}">${esc(rotulo(v))}</option>`).join("");
  if (valores.includes(atual)) sel.value = atual;
}
function fichasFiltradas() {
  const busca = $("busca").value.trim().toLowerCase();
  const inst = $("filtro-instrumento").value;
  const nivel = $("filtro-nivel").value;
  const tipo = $("filtro-tipo").value;
  return estado.fichas.filter((f) =>
    (!busca || `${f.title} ${f.composer || ""}`.toLowerCase().includes(busca)) &&
    (!inst || f.instrument === inst) &&
    (nivel === "" || String(f.level ?? 0) === nivel) &&
    (!tipo || f.type === tipo));
}
function renderizarFichas() {
  const lista = fichasFiltradas();
  $("partituras-resumo").textContent = estado.perfil?.role === "teacher"
    ? `${lista.length} de ${estado.fichas.length} fichas do acervo.`
    : lista.length
      ? `${lista.length} partitura(s) liberada(s) para você.`
      : "Nenhuma partitura liberada ainda — fale com o professor.";
  $("lista-partituras").innerHTML = lista.map((f) => `
    <article class="ficha">
      <h3>${esc(f.title)}</h3>
      ${f.composer ? `<p class="compositor">${esc(f.composer)}</p>` : ""}
      <div class="selos">
        ${f.instrument ? `<span class="selo">${esc(f.instrument)}</span>` : ""}
        <span class="selo">${f.level ? "N" + f.level : "Sem nível"}</span>
        ${f.type ? `<span class="selo selo-neutro">${esc(ROTULOS_TIPO[f.type] || f.type)}</span>` : ""}
        ${f.is_aebersold ? `<span class="selo selo-neutro">Jamey Aebersold${f.volume ? " · Vol. " + f.volume : ""} (só PDF)</span>` : ""}
        ${f.formation ? `<span class="selo selo-neutro">${esc(f.formation)}</span>` : ""}
      </div>
      ${f.has_file ? `
        <div class="acoes">
          <button class="btn btn-primario" data-abrir="${f.id}" type="button">Abrir</button>
          <button class="btn" data-baixar="${f.id}" type="button">Baixar</button>
        </div>`
      : `<p class="sem-arquivo">Sem PDF nesta ficha (só referência).</p>`}
    </article>`).join("");
  document.querySelectorAll("[data-abrir]").forEach((b) =>
    b.addEventListener("click", () => abrirArquivo(Number(b.dataset.abrir), false)));
  document.querySelectorAll("[data-baixar]").forEach((b) =>
    b.addEventListener("click", () => abrirArquivo(Number(b.dataset.baixar), true)));
}
["busca", "filtro-instrumento", "filtro-nivel", "filtro-tipo"].forEach((id) =>
  $(id).addEventListener("input", renderizarFichas));

async function abrirArquivo(id, baixar) {
  const ficha = estado.fichas.find((f) => f.id === id);
  if (!cfg.WORKER_URL || cfg.WORKER_URL.includes("SEU-USUARIO")) {
    aviso("O endereço dos arquivos (WORKER_URL no config.js) ainda não foi configurado.", true);
    return;
  }
  const janela = baixar ? null : window.open("", "_blank"); // antes do fetch, p/ não bloquear
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) throw new Error("sessao");
    const resp = await fetch(`${cfg.WORKER_URL.replace(/\/$/, "")}/file/${id}`, {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (resp.status === 403) throw new Error("sem-acesso");
    if (!resp.ok) throw new Error("http-" + resp.status);
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    if (baixar) {
      const ext = blob.type.includes("pdf") ? "pdf" : "jpg";
      const nome = (ficha?.file_name || ficha?.title || `partitura-${id}`)
        .replace(/[\\/:*?"<>|]/g, "-");
      const a = document.createElement("a");
      a.href = url; a.download = `${nome}.${ext}`;
      document.body.appendChild(a); a.click(); a.remove();
    } else if (janela) {
      janela.location.href = url;
    } else {
      window.location.href = url; // popup bloqueado: abre na mesma aba
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    if (janela) janela.close();
    aviso(e.message === "sem-acesso"
      ? "Esta partitura não está liberada para você."
      : "Não consegui abrir o arquivo agora. Tente de novo em instantes.", true);
  }
}

// ---------- dúvidas ----------
async function carregarDuvidas() {
  const { data, error } = await sb.from("questions")
    .select("*, profiles(name)").order("created_at", { ascending: false });
  if (error) return;
  const minhas = estado.perfil.role === "teacher"
    ? data : data.filter((q) => q.student_id === estado.perfil.id);
  $("lista-duvidas").innerHTML = minhas.length ? minhas.map((q) => `
    <article class="cartao duvida">
      <p class="meta">${estado.perfil.role === "teacher" ? esc(q.profiles?.name || "Aluno") + " · " : ""}${fmtDataHora(q.created_at)}</p>
      <p>${esc(q.body)}</p>
      ${q.answer
        ? `<div class="resposta"><strong>Resposta do professor</strong>
             <span class="meta">(${fmtDataHora(q.answered_at)})</span><p>${esc(q.answer)}</p></div>`
        : `<p class="aguardando">Aguardando resposta do professor…</p>`}
    </article>`).join("")
    : `<p class="texto-suave">Nenhuma dúvida enviada ainda.</p>`;
  if (estado.perfil.role === "teacher") renderizarDuvidasProfessor(data);
}
$("form-duvida").addEventListener("submit", async (e) => {
  e.preventDefault();
  const texto = $("duvida-texto").value.trim();
  if (!texto) return;
  const { error } = await sb.from("questions")
    .insert({ student_id: estado.perfil.id, body: texto });
  if (error) { aviso("Não consegui enviar a dúvida.", true); return; }
  $("duvida-texto").value = "";
  aviso("Dúvida enviada!");
  await carregarDuvidas();
});

// ---------- estudo da semana ----------
const CAMPOS_ESTUDO = ["solfejou", "dedilhou", "solfejou_e_tocou", "metronomo", "playback"];
const IDS_ESTUDO = {
  solfejou: "est-solfejou", dedilhou: "est-dedilhou",
  solfejou_e_tocou: "est-solfejou-e-tocou", metronomo: "est-metronomo",
  playback: "est-playback",
};
const ROTULOS_ESTUDO = { solfejou: "Solfejou", dedilhou: "Dedilhou", solfejou_e_tocou: "Solfejou e tocou", metronomo: "Metrônomo", playback: "Playback" };
function linhaDetalhe(d = {}) {
  const opcoes = estado.fichas.map((f) =>
    `<option value="${f.id}" ${f.id === d.score_id ? "selected" : ""}>${esc(f.title)}${f.composer ? " — " + esc(f.composer) : ""}</option>`).join("");
  const checks = CAMPOS_ESTUDO.map((c) =>
    `<label><input type="checkbox" data-det-campo="${c}" ${d[c] ? "checked" : ""}> ${ROTULOS_ESTUDO[c]}</label>`).join("");
  return `<div class="detalhe-estudo cartao">
    <select data-det-ficha><option value="">Escolha a partitura…</option>${opcoes}</select>
    <input data-det-pagina placeholder="Página / exercício (ex.: pág. 12, ex. 3)" value="${esc(d.pagina || "")}">
    <div class="estudo-opcoes">${checks}</div>
    <button type="button" class="btn btn-fantasma" data-det-remover>Remover</button>
  </div>`;
}
function renderizarDetalhes(detalhes) {
  $("estudo-detalhes").innerHTML = (detalhes?.length ? detalhes : [{}]).map(linhaDetalhe).join("");
  document.querySelectorAll("[data-det-remover]").forEach((b) =>
    b.addEventListener("click", () => b.closest(".detalhe-estudo").remove()));
}
$("btn-add-detalhe").addEventListener("click", () => {
  $("estudo-detalhes").insertAdjacentHTML("beforeend", linhaDetalhe());
  const linhas = document.querySelectorAll(".detalhe-estudo");
  linhas[linhas.length - 1].querySelector("[data-det-remover]")
    .addEventListener("click", (e) => e.target.closest(".detalhe-estudo").remove());
});
function coletarDetalhes() {
  return [...document.querySelectorAll(".detalhe-estudo")].map((el) => {
    const d = { score_id: Number(el.querySelector("[data-det-ficha]").value) || null,
      pagina: el.querySelector("[data-det-pagina]").value.trim() };
    CAMPOS_ESTUDO.forEach((c) => { d[c] = el.querySelector(`[data-det-campo="${c}"]`).checked; });
    return d;
  }).filter((d) => d.score_id);
}
async function carregarEstudo() {
  $("semana-titulo").textContent = rotuloSemana(estado.semanaEstudo);
  const { data } = await sb.from("study_logs").select("*")
    .eq("student_id", estado.perfil.id)
    .eq("week_start", isoLocal(estado.semanaEstudo)).maybeSingle();
  CAMPOS_ESTUDO.forEach((c) => { $(IDS_ESTUDO[c]).checked = !!data?.[c]; });
  renderizarDetalhes(data?.details);
  $("estudo-status").textContent = data ? "Registro já salvo nesta semana." : "";
}
function mudarSemanaEstudo(delta) {
  estado.semanaEstudo.setDate(estado.semanaEstudo.getDate() + 7 * delta);
  carregarEstudo();
}
$("semana-anterior").addEventListener("click", () => mudarSemanaEstudo(-1));
$("semana-seguinte").addEventListener("click", () => mudarSemanaEstudo(1));
$("btn-semana-atual").addEventListener("click", () => {
  estado.semanaEstudo = segundaDaSemana(new Date());
  carregarEstudo();
});
$("btn-salvar-estudo").addEventListener("click", async () => {
  const registro = { student_id: estado.perfil.id, week_start: isoLocal(estado.semanaEstudo) };
  CAMPOS_ESTUDO.forEach((c) => { registro[c] = $(IDS_ESTUDO[c]).checked; });
  registro.details = coletarDetalhes();
  const { error } = await sb.from("study_logs")
    .upsert(registro, { onConflict: "student_id,week_start" });
  $("estudo-status").textContent = error
    ? "Não consegui salvar. Tente de novo." : "Salvo ✓";
});

// ---------- área do professor ----------
async function carregarProfessor() {
  const [{ data: alunos }, { data: regras }] = await Promise.all([
    sb.from("profiles").select("*").eq("role", "student").order("name"),
    sb.from("grants").select("*, profiles(name)").order("id"),
  ]);
  estado.alunos = alunos || [];
  $("professor-resumo").textContent =
    `${estado.alunos.length} aluno(s) cadastrado(s) · ${estado.fichas.length} fichas no acervo · ${(regras || []).length} regra(s) de liberação.`;
  $("lista-turmas").innerHTML = distintos(estado.alunos.map((a) => a.class_name))
    .map((t) => `<option value="${esc(t)}">`).join("");
  $("lib-aluno").innerHTML = estado.alunos.length
    ? estado.alunos.map((a) => `<option value="${a.id}">${esc(a.name)}${a.class_name ? " (" + esc(a.class_name) + ")" : ""}</option>`).join("")
    : `<option value="">— nenhum aluno cadastrado —</option>`;
  renderizarAlunos();
  renderizarRegras(regras || []);
  await carregarDuvidas();
  await carregarRegistros();
}

function renderizarAlunos() {
  $("lista-alunos").innerHTML = estado.alunos.length ? `
    <table><thead><tr>
      <th>Nome</th><th>Instrumento</th><th>Nível</th><th>Turma</th><th>Ativo</th><th></th>
    </tr></thead><tbody>
    ${estado.alunos.map((a) => `<tr data-aluno="${a.id}">
      <td>${esc(a.name)}</td>
      <td><input class="mini" data-campo="instrument" list="lista-instrumentos" value="${esc(a.instrument || "")}"></td>
      <td><select data-campo="level">
        <option value="">—</option>
        ${[1, 2, 3, 4].map((n) => `<option value="${n}" ${a.level === n ? "selected" : ""}>N${n}</option>`).join("")}
      </select></td>
      <td><input class="mini" data-campo="class_name" list="lista-turmas" value="${esc(a.class_name || "")}"></td>
      <td><input type="checkbox" data-campo="active" ${a.active ? "checked" : ""} aria-label="Aluno ativo"></td>
      <td><button class="btn" data-salvar-aluno="${a.id}" type="button">Salvar</button></td>
    </tr>`).join("")}
    </tbody></table>`
    : `<p class="texto-suave">Nenhum aluno cadastrado ainda. Crie o primeiro no formulário acima.</p>`;
  document.querySelectorAll("[data-salvar-aluno]").forEach((b) =>
    b.addEventListener("click", async () => {
      const linha = b.closest("tr");
      const dados = {};
      linha.querySelectorAll("[data-campo]").forEach((campo) => {
        const nome = campo.dataset.campo;
        if (nome === "active") dados.active = campo.checked;
        else if (nome === "level") dados.level = campo.value ? Number(campo.value) : null;
        else dados[nome] = campo.value.trim() || null;
      });
      const { error } = await sb.from("profiles").update(dados).eq("id", b.dataset.salvarAluno);
      aviso(error ? "Não consegui salvar o aluno." : "Aluno atualizado.", !!error);
      if (!error) await carregarProfessor();
    }));
}

$("form-criar-aluno").addEventListener("submit", async (e) => {
  e.preventDefault();
  const status = $("criar-aluno-status");
  status.textContent = "Criando aluno…";
  const corpo = {
    name: $("novo-nome").value.trim(),
    email: $("novo-email").value.trim(),
    password: $("novo-senha").value,
    instrument: $("novo-instrumento").value.trim() || null,
    level: $("novo-nivel").value ? Number($("novo-nivel").value) : null,
    class_name: $("novo-turma").value.trim() || null,
  };
  const { data, error } = await sb.functions.invoke("create-student", { body: corpo });
  if (error || data?.error) {
    let detalhe = data?.error || "";
    if (!detalhe && error?.context?.json) {
      try { detalhe = (await error.context.json())?.error || ""; } catch { /* sem detalhe */ }
    }
    status.textContent = "Não consegui criar o aluno" + (detalhe ? `: ${detalhe}` : "") +
      ". Confira se a Edge Function create-student foi publicada (README, passo 4). " +
      "Alternativa: crie o usuário em Supabase > Authentication > Users e depois ajuste o perfil na tabela profiles.";
    return;
  }
  status.textContent = `Aluno ${corpo.name} criado. Passe a senha temporária para ele.`;
  e.target.reset();
  await carregarProfessor();
});

// liberações
function alternarFormularioLiberacao() {
  const turma = $("lib-alvo-tipo").value === "turma";
  $("lib-alvo-aluno-wrap").hidden = turma;
  $("lib-alvo-turma-wrap").hidden = !turma;
  const instrumento = $("lib-escopo").value === "instrumento";
  $("lib-ficha-wrap").hidden = instrumento;
  $("lib-instrumento-wrap").hidden = !instrumento;
}
$("lib-alvo-tipo").addEventListener("change", alternarFormularioLiberacao);
$("lib-escopo").addEventListener("change", alternarFormularioLiberacao);

const fichasSelecionadas = new Set();
function atualizarContagemFichas() {
  const n = fichasSelecionadas.size;
  $("lib-ficha-contagem").textContent = n
    ? `${n} ficha${n > 1 ? "s" : ""} selecionada${n > 1 ? "s" : ""}.`
    : "Nenhuma ficha selecionada.";
}
function preencherFichasLiberacao() {
  const busca = ($("lib-ficha-busca")?.value || "").trim().toLowerCase();
  const candidatas = estado.fichas.filter((f) =>
    !busca || `${f.title} ${f.composer || ""} ${f.instrument || ""}`.toLowerCase().includes(busca));
  $("lib-ficha").innerHTML = candidatas.slice(0, 200).map((f) => `
    <label class="ficha-check">
      <input type="checkbox" value="${f.id}" ${fichasSelecionadas.has(f.id) ? "checked" : ""}>
      <span>#${f.id} · ${esc(f.title)}${f.composer ? " — " + esc(f.composer) : ""}${f.instrument ? " · " + esc(f.instrument) : ""}${f.level ? " · N" + f.level : ""}${f.has_file ? "" : " · sem PDF"}</span>
    </label>`).join("") ||
    `<p class="texto-suave">— nenhuma ficha encontrada —</p>`;
  $("lib-ficha").querySelectorAll('input[type="checkbox"]').forEach((c) =>
    c.addEventListener("change", () => {
      const id = Number(c.value);
      if (c.checked) fichasSelecionadas.add(id); else fichasSelecionadas.delete(id);
      atualizarContagemFichas();
    }));
  atualizarContagemFichas();
  preencherSelect($("lib-instrumento"),
    distintos(estado.fichas.map((f) => f.instrument)), "Escolha o instrumento");
  const sel = $("lib-instrumento");
  if (sel.options[0]?.value === "") sel.remove(0);
}
$("lib-ficha-busca").addEventListener("input", preencherFichasLiberacao);

$("form-liberacao").addEventListener("submit", async (e) => {
  e.preventDefault();
  const regra = { effect: $("lib-efeito").value, student_id: null, class_name: null,
                  score_id: null, instrument: null, level: null };
  if ($("lib-alvo-tipo").value === "turma") {
    regra.class_name = $("lib-turma").value.trim();
    if (!regra.class_name) { $("liberacao-status").textContent = "Informe a turma."; return; }
  } else {
    regra.student_id = $("lib-aluno").value;
    if (!regra.student_id) { $("liberacao-status").textContent = "Cadastre um aluno primeiro."; return; }
  }
  let regras = [regra];
  if ($("lib-escopo").value === "ficha") {
    const ids = [...fichasSelecionadas];
    if (!ids.length) { $("liberacao-status").textContent = "Escolha ao menos uma ficha."; return; }
    regras = ids.map((id) => ({ ...regra, score_id: id }));
  } else {
    regra.instrument = $("lib-instrumento").value;
    regra.level = $("lib-nivel").value === "" ? null : Number($("lib-nivel").value);
    if (!regra.instrument) { $("liberacao-status").textContent = "Escolha o instrumento."; return; }
  }
  const { error } = await sb.from("grants").insert(regras);
  $("liberacao-status").textContent = error
    ? "Não consegui salvar a regra." : (regras.length > 1 ? `${regras.length} regras salvas ✓` : "Regra salva ✓");
  if (!error) { fichasSelecionadas.clear(); await carregarProfessor(); }
});

function descreverRegra(r) {
  const alvo = r.student_id ? (r.profiles?.name || "aluno") : `turma ${r.class_name}`;
  let escopo;
  if (r.score_id) {
    const f = estado.fichas.find((x) => x.id === r.score_id);
    escopo = f ? `ficha “${f.title}” (#${f.id})` : `ficha #${r.score_id}`;
  } else {
    escopo = `${r.instrument}${r.level === null || r.level === undefined
      ? " (todos os níveis)" : r.level === 0 ? " (sem nível)" : " N" + r.level}`;
  }
  return { alvo, escopo };
}
function renderizarRegras(regras) {
  if (!regras.length) {
    $("lista-liberacoes").innerHTML =
      `<p class="texto-suave">Nenhuma regra ainda — os alunos não veem nenhuma partitura até você liberar.</p>`;
    return;
  }
  const grupos = new Map();
  for (const r of regras) {
    const alvo = r.student_id ? (r.profiles?.name || "aluno") : `Turma ${r.class_name}`;
    if (!grupos.has(alvo)) grupos.set(alvo, []);
    grupos.get(alvo).push(r);
  }
  $("lista-liberacoes").innerHTML = [...grupos.entries()]
    .sort((x, y) => x[0].localeCompare(y[0], "pt-BR"))
    .map(([alvo, lista]) => `
      <h4>${esc(alvo)} <span class="texto-suave">(${lista.length} regra${lista.length > 1 ? "s" : ""})</span></h4>
      <table><thead><tr><th>Efeito</th><th>O quê</th><th></th></tr></thead><tbody>
      ${lista.map((r) => {
        const d = descreverRegra(r);
        return `<tr>
          <td>${r.effect === "allow"
            ? '<span class="selo">Liberar</span>' : '<span class="selo" style="border-color:#7a2e2e;color:var(--erro)">Bloquear</span>'}</td>
          <td>${esc(d.escopo)}</td>
          <td><button class="btn btn-perigo" data-revogar="${r.id}" type="button">Revogar</button></td>
        </tr>`;
      }).join("")}
      </tbody></table>`)
    .join("");
  document.querySelectorAll("[data-revogar]").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm("Revogar esta regra?")) return;
      const { error } = await sb.from("grants").delete().eq("id", b.dataset.revogar);
      aviso(error ? "Não consegui revogar." : "Regra revogada.", !!error);
      if (!error) await carregarProfessor();
    }));
}

function renderizarDuvidasProfessor(duvidas) {
  const ordenadas = [...duvidas].sort((a, b) =>
    (a.answer ? 1 : 0) - (b.answer ? 1 : 0) ||
    new Date(b.created_at) - new Date(a.created_at));
  $("lista-duvidas-professor").innerHTML = ordenadas.length ? ordenadas.map((q) => `
    <article class="cartao duvida">
      <p class="meta"><strong>${esc(q.profiles?.name || "Aluno")}</strong> · ${fmtDataHora(q.created_at)}
        ${q.answer ? "· respondida" : "· aguardando"}</p>
      <p>${esc(q.body)}</p>
      <label for="resposta-${q.id}">Sua resposta</label>
      <textarea id="resposta-${q.id}" rows="3" maxlength="4000">${esc(q.answer || "")}</textarea>
      <div class="acoes" style="margin-top:.6rem">
        <button class="btn btn-primario" data-responder="${q.id}" type="button">
          ${q.answer ? "Atualizar resposta" : "Responder"}</button>
      </div>
    </article>`).join("")
    : `<p class="texto-suave">Nenhuma dúvida recebida ainda.</p>`;
  document.querySelectorAll("[data-responder]").forEach((b) =>
    b.addEventListener("click", async () => {
      const texto = $("resposta-" + b.dataset.responder).value.trim();
      if (!texto) { aviso("Escreva a resposta antes de salvar.", true); return; }
      const { error } = await sb.from("questions")
        .update({ answer: texto, answered_at: new Date().toISOString() })
        .eq("id", b.dataset.responder);
      aviso(error ? "Não consegui salvar a resposta." : "Resposta salva ✓", !!error);
      if (!error) await carregarDuvidas();
    }));
}

async function carregarRegistros() {
  $("reg-semana-titulo").textContent = rotuloSemana(estado.semanaRegistros);
  const { data } = await sb.from("study_logs").select("*")
    .eq("week_start", isoLocal(estado.semanaRegistros));
  const porAluno = new Map((data || []).map((r) => [r.student_id, r]));
  const cabecalho = ["Aluno", "Solfejou", "Dedilhou", "Solfejou e tocou", "Metrônomo", "Playback"];
  $("lista-registros").innerHTML = estado.alunos.length ? `
    <table><thead><tr>${cabecalho.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>
    ${estado.alunos.map((a) => {
      const r = porAluno.get(a.id);
      const celula = (campo) => r
        ? `<td class="${r[campo] ? "marca-sim" : "marca-nao"}">${r[campo] ? "✓" : "—"}</td>`
        : `<td class="marca-nao">sem registro</td>`;
      const det = (r?.details || []).map((d) => {
        const f = estado.fichas.find((x) => x.id === d.score_id);
        const feitos = CAMPOS_ESTUDO.filter((c) => d[c]).map((c) => ROTULOS_ESTUDO[c]).join(", ");
        return `<div>${esc(f ? f.title : "Partitura " + d.score_id)}${d.pagina ? " · " + esc(d.pagina) : ""}${feitos ? " · " + esc(feitos) : ""}</div>`;
      }).join("");
      return `<tr><td>${esc(a.name)}${det ? `<div class="texto-suave">${det}</div>` : ""}</td>${CAMPOS_ESTUDO.map(celula).join("")}</tr>`;
    }).join("")}
    </tbody></table>`
    : `<p class="texto-suave">Nenhum aluno cadastrado ainda.</p>`;
}
$("reg-semana-anterior").addEventListener("click", () => {
  estado.semanaRegistros.setDate(estado.semanaRegistros.getDate() - 7);
  carregarRegistros();
});
$("reg-semana-seguinte").addEventListener("click", () => {
  estado.semanaRegistros.setDate(estado.semanaRegistros.getDate() + 7);
  carregarRegistros();
});

iniciar();
