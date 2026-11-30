import { describe, expect, it } from 'vitest';
import { cnpjValido, formatarCnpj, normalizarReceita } from './cnpj';

describe('cnpj', () => {
  it('valida digitos', () => {
    expect(cnpjValido('39.501.387/0001-03')).toBe(true);
    expect(cnpjValido('39.501.387/0001-04')).toBe(false);
    expect(cnpjValido('11111111111111')).toBe(false);
    expect(cnpjValido('123')).toBe(false);
  });
  it('formata', () => {
    expect(formatarCnpj('39501387000103')).toBe('39.501.387/0001-03');
  });
  it('normaliza resposta da Receita', () => {
    const r = normalizarReceita({
      cnpj: '39501387000103', razao_social: 'EMPRESA LTDA', nome_fantasia: '', descricao_situacao_cadastral: 'ATIVA',
      descricao_tipo_de_logradouro: 'RUA', logradouro: 'DAS FLORES', numero: '10', bairro: 'CENTRO', municipio: 'SAO PAULO', uf: 'SP',
    });
    expect(r).toMatchObject({ razaoSocial: 'EMPRESA LTDA', nomeFantasia: null, situacao: 'ATIVA', cidade: 'SAO PAULO', uf: 'SP' });
    expect(r.endereco).toBe('RUA DAS FLORES, 10, CENTRO');
  });
});
