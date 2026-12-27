import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hashPasswordArgon2id,
  validateCertificateBuffer,
  validatePasswordPolicy,
  verifyPasswordArgon2id,
} from '../src/lib/security.ts';
import { isPrivateOrInternalHost, isSafeHttpUrl } from '../src/shared/sanitize.ts';

describe('Segurança, Argon2id e Proteção SSRF', () => {
  it('gera hash Argon2id válido e verifica palavras-passe corretamente', async () => {
    const hash = await hashPasswordArgon2id('RiverRadar2026!');
    assert.ok(hash.startsWith('$argon2id$'), 'O hash deve usar algoritmo Argon2id');
    assert.equal(await verifyPasswordArgon2id(hash, 'RiverRadar2026!'), true);
    assert.equal(await verifyPasswordArgon2id(hash, 'SenhaErrada123'), false);
    assert.equal(await verifyPasswordArgon2id(null, 'RiverRadar2026!'), false);
  });

  it('impõe política mínima de palavra-passe segura', () => {
    assert.ok(validatePasswordPolicy('curta1') !== null);
    assert.ok(validatePasswordPolicy('apenasletras') !== null);
    assert.equal(validatePasswordPolicy('Estudante2026'), null);
  });

  it('bloqueia endereços internos/SSRF e protocolos inseguros', () => {
    assert.equal(isPrivateOrInternalHost('localhost'), true);
    assert.equal(isPrivateOrInternalHost('127.0.0.1'), true);
    assert.equal(isPrivateOrInternalHost('169.254.169.254'), true);
    assert.equal(isPrivateOrInternalHost('10.0.0.12'), true);
    assert.equal(isPrivateOrInternalHost('192.168.1.10'), true);
    assert.equal(isPrivateOrInternalHost('opportunitiesforafricans.com'), false);

    assert.equal(isSafeHttpUrl('javascript:alert(1)'), null);
    assert.equal(isSafeHttpUrl('http://127.0.0.1:3000/api'), null);
    assert.equal(isSafeHttpUrl('http://169.254.169.254/latest/meta-data'), null);
    assert.equal(
      isSafeHttpUrl('https://unitel.ao/estagios?utm_source=fb&fbclid=123&curso=it'),
      'https://unitel.ao/estagios?curso=it',
    );
  });

  it('valida ficheiros por magic bytes reais contra extensões falsificadas', () => {
    const fakePdf = Buffer.from('<script>alert(1)</script>');
    assert.throws(() => validateCertificateBuffer(fakePdf, 'certificado.pdf'));

    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj');
    const validated = validateCertificateBuffer(validPdf, '../../certificado final.pdf');
    assert.equal(validated.extension, '.pdf');
    assert.equal(validated.mimeType, 'application/pdf');
    assert.ok(!validated.safeOriginalName.includes('..'));
  });
});
