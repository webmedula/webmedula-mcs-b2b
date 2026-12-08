(async function () {
  const { esc, api } = window.MCS;
  const site = await window.MCS.iniciar('cadastro');
  const $ = (id) => document.getElementById(id);

  $('tipoCliente').innerHTML = (site.tiposCliente || []).map((t) => `<option>${esc(t)}</option>`).join('');

  const msg = (tipo, texto) => {
    $('msg').innerHTML = texto ? `<div class="msg msg-${tipo}" role="${tipo === 'erro' ? 'alert' : 'status'}">${texto}</div>` : '';
  };

  const empresa = () => document.querySelector('input[name="tipoPessoa"]:checked').value === 'PJ';
  const mascara = (v) => {
    if (!empresa()) {
      return v.replace(/\D/g, '').slice(0, 11)
        .replace(/^(\d{3})(\d)/, '$1.$2')
        .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
    }
    return v.replace(/\D/g, '').slice(0, 14)
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  };
  // Troca entre pessoa fisica (CPF) e empresa (CNPJ, com consulta na Receita e tipo de empresa).
  function trocarTipo() {
    const pj = empresa();
    $('rotulo-doc').textContent = pj ? 'CNPJ da empresa' : 'CPF';
    $('documento').placeholder = pj ? '00.000.000/0000-00' : '000.000.000-00';
    $('documento').value = '';
    $('consultar').hidden = !pj;
    $('campo-tipo').hidden = !pj;
    $('receita').innerHTML = '';
    msg('', '');
  }
  document.querySelectorAll('input[name="tipoPessoa"]').forEach((r) => r.addEventListener('change', trocarTipo));
  if (new URLSearchParams(location.search).get('tipo') === 'empresa') {
    document.querySelector('input[name="tipoPessoa"][value="PJ"]').checked = true;
  }
  trocarTipo();

  $('documento').addEventListener('input', (e) => { e.target.value = mascara(e.target.value); });

  async function consultar() {
    if (!empresa()) return;
    const cnpj = $('documento').value.replace(/\D/g, '');
    $('receita').innerHTML = '';
    if (cnpj.length !== 14) return msg('erro', 'Digite os 14 números do CNPJ.');
    msg('', '');
    $('consultar').disabled = true;
    $('consultar').textContent = 'Consultando…';
    try {
      const r = await api(`/api/cnpj/${cnpj}`);
      const ativo = !r.situacao || /ativa/i.test(r.situacao);
      $('receita').innerHTML = `<div class="receita"><strong>${esc(r.razaoSocial)}</strong>
        ${r.nomeFantasia ? `${esc(r.nomeFantasia)}<br>` : ''}${esc([r.cidade, r.uf].filter(Boolean).join('/'))}${r.situacao ? `<br>Situação na Receita: ${esc(r.situacao)}` : ''}</div>`;
      if (!ativo) msg('info', 'Este CNPJ não aparece como ativo na Receita. Você pode enviar, mas a aprovação depende de regularização.');
      $('contatoNome').focus();
    } catch (e) {
      msg(e.status === 503 ? 'info' : 'erro', esc(e.message));
    } finally {
      $('consultar').disabled = false;
      $('consultar').textContent = 'Consultar';
    }
  }
  $('consultar').addEventListener('click', consultar);
  $('documento').addEventListener('blur', () => {
    if (empresa() && $('documento').value.replace(/\D/g, '').length === 14 && !$('receita').innerHTML) consultar();
  });

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!$('aceite').checked) return msg('erro', 'Marque a autorização para enviar o cadastro.');
    const digitos = $('documento').value.replace(/\D/g, '');
    if (digitos.length !== (empresa() ? 14 : 11)) return msg('erro', empresa() ? 'Digite os 14 números do CNPJ.' : 'Digite os 11 números do CPF.');
    const f = new FormData(e.target);
    const corpo = Object.fromEntries(f.entries());
    corpo.aceite = true;
    $('enviar').disabled = true;
    $('enviar').textContent = 'Enviando…';
    try {
      const r = await api('/api/cadastro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
      e.target.innerHTML = `<div class="msg msg-ok" role="status"><strong>Cadastro enviado.</strong><br>Recebemos os dados de ${esc(r.razaoSocial)}. Vamos entrar em contato pelo e-mail ou telefone informado.</div>
        <a class="btn btn-escuro" href="/catalogo">Voltar ao catálogo</a>`;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      msg('erro', esc(err.message));
      $('enviar').disabled = false;
      $('enviar').textContent = 'Enviar cadastro';
    }
  });
})();
