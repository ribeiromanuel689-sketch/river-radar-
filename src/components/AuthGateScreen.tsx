import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { RiverRadarLogo } from './RiverRadarLogo.tsx';
import { preloadFirebaseAuth } from '../lib/firebase.ts';

export interface PasswordAuthPayload {
  mode: 'register' | 'login';
  email: string;
  password: string;
  confirmPassword?: string;
  fullName?: string;
  phone?: string;
  rememberMe?: boolean;
}

interface AuthGateScreenProps {
  initialMode: 'register' | 'login';
  signingIn: boolean;
  errorMsg: string | null;
  onBackToWelcome: () => void;
  onClearError: () => void;
  onAuthenticateWithGoogle: () => Promise<void>;
  onAuthenticateWithPassword: (payload: PasswordAuthPayload) => Promise<void>;
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  initialMode,
  signingIn,
  errorMsg,
  onBackToWelcome,
  onClearError,
  onAuthenticateWithGoogle,
  onAuthenticateWithPassword,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>(initialMode);

  // Login state
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // Simplified Registration state (ONLY Name, Email/Phone, Password, Confirm Password)
  const [fullName, setFullName] = useState('');
  const [contactType, setContactType] = useState<'email' | 'phone'>('email');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('+244 ');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Recovery state
  const [recoverEmail, setRecoverEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    preloadFirebaseAuth();
  }, []);

  const handleModeSwitch = (nextMode: 'login' | 'register' | 'recover') => {
    setMode(nextMode);
    setLocalError(null);
    setRecoveryNotice(null);
    onClearError();
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmed = identifier.trim();
    if (!trimmed) {
      setLocalError('Introduza o seu email, telefone (+244) ou nome de utilizador.');
      return;
    }
    if (!loginPassword) {
      setLocalError('Introduza a sua palavra-passe.');
      return;
    }

    await onAuthenticateWithPassword({
      mode: 'login',
      email: trimmed,
      password: loginPassword,
      rememberMe,
    });
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    if (fullName.trim().length < 2) {
      setLocalError('Indique o seu nome completo (mínimo 2 caracteres).');
      return;
    }

    if (contactType === 'email') {
      const cleanEmail = regEmail.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
        setLocalError('Indique um endereço de e-mail válido.');
        return;
      }
    } else {
      const digits = regPhone.replace(/\D/g, '');
      if (digits.length < 9) {
        setLocalError('Indique um número de telefone válido (ex.: +244 923 000 000).');
        return;
      }
    }

    if (regPassword.length < 8 || !/[A-Za-z]/.test(regPassword) || !/\d/.test(regPassword)) {
      setLocalError('A palavra-passe deve ter pelo menos 8 caracteres com letras e números.');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setLocalError('As palavras-passe não coincidem.');
      return;
    }

    await onAuthenticateWithPassword({
      mode: 'register',
      fullName: fullName.trim(),
      email: contactType === 'email' ? regEmail.trim().toLowerCase() : '',
      phone: contactType === 'phone' ? regPhone.trim() : '',
      password: regPassword,
      confirmPassword: regConfirmPassword,
      rememberMe: true,
    });
  };

  const handleForgotRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setRecoveryNotice(null);
    const trimmedEmail = recoverEmail.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedEmail)) {
      setLocalError('Indique um endereço de e-mail válido.');
      return;
    }
    setRecoveryBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'RiverRadar' },
        body: JSON.stringify({ email: trimmedEmail }),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      let data: { error?: string; message?: string } | null = null;
      if (contentType.includes('application/json')) {
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      }
      if (!res.ok) {
        setLocalError(
          data?.error ||
            (res.status === 404 || res.status === 405
              ? 'O servidor de autenticação (/api/auth) não foi encontrado neste domínio.'
              : 'Não foi possível processar o pedido.'),
        );
      } else {
        setRecoveryNotice(
          data?.message || 'Se o endereço existir, o pedido foi registado.',
        );
      }
    } catch {
      setLocalError('Erro de ligação ao solicitar recuperação.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleResetConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setRecoveryNotice(null);
    if (!resetToken.trim()) {
      setLocalError('Introduza o código de recuperação.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setLocalError('A nova palavra-passe deve ter pelo menos 8 caracteres com letras e números.');
      return;
    }
    setRecoveryBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'RiverRadar' },
        body: JSON.stringify({ token: resetToken.trim(), newPassword }),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      let data: { error?: string; message?: string } | null = null;
      if (contentType.includes('application/json')) {
        try {
          data = await res.json();
        } catch {
          data = null;
        }
      }
      if (!res.ok) {
        setLocalError(
          data?.error ||
            (res.status === 404 || res.status === 405
              ? 'O servidor de autenticação (/api/auth) não foi encontrado neste domínio.'
              : 'Código inválido ou expirado.'),
        );
      } else {
        setRecoveryNotice(data?.message || 'Palavra-passe atualizada com sucesso.');
        setResetToken('');
        setNewPassword('');
      }
    } catch {
      setLocalError('Erro de ligação ao redefinir palavra-passe.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const activeError = localError || errorMsg;
  const inputCls =
    'w-full min-h-[48px] rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 pl-11 pr-10 py-3 text-sm text-[#172B40] dark:text-slate-100 placeholder:text-[#64748B] focus:border-[#2583C5] focus:outline-none';

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#F8FAFC] dark:bg-[#0B1120] text-[#172B40] dark:text-slate-100">
      <header className="mx-auto w-full max-w-4xl px-5 pt-5 flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToWelcome}
          aria-label="Voltar às boas-vindas"
          className="h-11 w-11 inline-flex items-center justify-center rounded-full border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 text-[#172B40] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        {mode !== 'login' ? (
          <button
            type="button"
            onClick={() => handleModeSwitch('login')}
            className="min-h-[44px] px-2 text-xs font-semibold text-[#123D65] dark:text-sky-300 hover:underline cursor-pointer"
          >
            Já tenho conta · Entrar
          </button>
        ) : (
          <button
            type="button"
            onClick={() => handleModeSwitch('register')}
            className="min-h-[44px] px-2 text-xs font-semibold text-[#123D65] dark:text-sky-300 hover:underline cursor-pointer"
          >
            Criar conta
          </button>
        )}
      </header>

      <main className="flex-1 flex items-center justify-center px-5 py-6">
        <div className="w-full max-w-md space-y-6">
          {/* Clean Brand Header */}
          <div className="flex flex-col items-center text-center space-y-3">
            <RiverRadarLogo mode="symbol" size="lg" />
            <div className="space-y-1">
              <p className="font-display text-sm font-bold text-[#123D65] dark:text-sky-300">
                River Radar
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-[#172B40] dark:text-white">
                {mode === 'login'
                  ? 'Bem-vindo de volta'
                  : mode === 'register'
                    ? 'Criar conta'
                    : 'Recuperar acesso'}
              </h1>
              <p className="text-sm text-[#64748B] dark:text-slate-400">
                {mode === 'login'
                  ? 'Inicia sessão para continuar'
                  : mode === 'register'
                    ? 'Apenas os dados essenciais para entrar rapidamente'
                    : 'Recupera a sua conta com verificação segura'}
              </p>
            </div>
          </div>

          {activeError && (
            <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200">
              {activeError}
            </div>
          )}

          {recoveryNotice && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200">
              {recoveryNotice}
            </div>
          )}

          {/* LOGIN VIEW (Cardless flat fields) */}
          {mode === 'login' && (
            <div className="space-y-5">
              <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                <div className="relative">
                  <User className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                  <input
                    id="auth-identifier"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Email, telefone (+244) ou utilizador"
                    className={inputCls}
                  />
                  {identifier && (
                    <button
                      type="button"
                      onClick={() => setIdentifier('')}
                      aria-label="Limpar campo"
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <XCircle className="h-4.5 w-4.5" />
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                  <input
                    id="auth-login-password"
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Palavra-passe"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    aria-label={showLoginPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showLoginPassword ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 px-1 text-xs">
                  <label className="inline-flex items-center gap-2 text-[#475569] dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-4 w-4 rounded border-[#CBD5E1] text-[#123D65] focus:ring-[#2583C5]"
                    />
                    <span>Lembrar-me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => handleModeSwitch('recover')}
                    className="font-semibold text-[#123D65] dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Esqueceste a palavra-passe?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="min-h-[52px] w-full inline-flex items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-[#123D65] via-[#1B5F96] to-[#2583C5] hover:brightness-105 disabled:opacity-65 px-6 py-3 text-base font-semibold text-white transition-all cursor-pointer"
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="h-4.5 w-4.5 animate-spin" />
                      <span>A verificar credenciais...</span>
                    </>
                  ) : (
                    <>
                      <span>Entrar</span>
                      <ArrowRight className="h-4.5 w-4.5" />
                    </>
                  )}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#E2E8F0] dark:border-slate-800" />
                <span className="mx-3 shrink text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  OU CONTINUA COM
                </span>
                <div className="flex-grow border-t border-[#E2E8F0] dark:border-slate-800" />
              </div>

              <button
                type="button"
                disabled={signingIn}
                onClick={() => onAuthenticateWithGoogle()}
                className="min-h-[48px] w-full inline-flex items-center justify-center gap-3 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-65 px-5 py-3 text-sm font-semibold text-[#172B40] dark:text-slate-100 transition-colors cursor-pointer"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.95h5.56c-.24 1.27-.96 2.35-2.04 3.08l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.47 0-.72-.06-1.41-.19-2.12H12Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.71-4.2H2.88v2.64A10.17 10.17 0 0 0 12 22Z"
                  />
                  <path
                    fill="#4A90E2"
                    d="M6.29 13.75a6.12 6.12 0 0 1 0-3.5V7.61H2.88a10.18 10.18 0 0 0 0 8.78l3.41-2.64Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.02 14.74 2 12 2A10.17 10.17 0 0 0 2.88 7.61l3.41 2.64c.81-2.41 3.06-4.2 5.71-4.2Z"
                  />
                </svg>
                <span>Continuar com Google</span>
              </button>

              <p className="text-center text-sm text-[#64748B] dark:text-slate-400">
                Não tens conta?{' '}
                <button
                  type="button"
                  onClick={() => handleModeSwitch('register')}
                  className="font-semibold text-[#123D65] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Criar conta
                </button>
              </p>
            </div>
          )}

          {/* SIMPLIFIED REGISTRATION VIEW (Cardless, single step: Nome, Email/Telefone, Palavra-passe, Confirmar) */}
          {mode === 'register' && (
            <div className="space-y-5">
              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div className="relative">
                  <User className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                  <input
                    type="text"
                    required
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Nome completo"
                    className={inputCls}
                  />
                </div>

                {/* Email or Phone toggle */}
                <div className="grid grid-cols-2 rounded-2xl bg-slate-200/70 dark:bg-slate-900 p-1">
                  <button
                    type="button"
                    onClick={() => setContactType('email')}
                    className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      contactType === 'email'
                        ? 'bg-white dark:bg-slate-800 text-[#123D65] dark:text-white'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    Usar Email
                  </button>
                  <button
                    type="button"
                    onClick={() => setContactType('phone')}
                    className={`min-h-[40px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      contactType === 'phone'
                        ? 'bg-white dark:bg-slate-800 text-[#123D65] dark:text-white'
                        : 'text-[#64748B] dark:text-slate-400'
                    }`}
                  >
                    Telefone (+244)
                  </button>
                </div>

                {contactType === 'email' ? (
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="E-mail"
                      className={inputCls}
                    />
                  </div>
                ) : (
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                    <input
                      type="tel"
                      required
                      autoComplete="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="+244 923 000 000"
                      className={inputCls}
                    />
                  </div>
                )}

                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Palavra-passe (8+ letras e números)"
                    className={inputCls}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((p) => !p)}
                    aria-label={showRegPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe'}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showRegPassword ? <Eye className="h-4.5 w-4.5" /> : <EyeOff className="h-4.5 w-4.5" />}
                  </button>
                </div>

                <div className="relative">
                  <Lock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-[#64748B]" />
                  <input
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder="Confirmar palavra-passe"
                    className={inputCls}
                  />
                </div>

                <button
                  type="submit"
                  disabled={signingIn}
                  className="min-h-[52px] w-full inline-flex items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-[#123D65] via-[#1B5F96] to-[#2583C5] hover:brightness-105 disabled:opacity-65 px-6 py-3 text-base font-semibold text-white transition-all cursor-pointer"
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="h-4.5 w-4.5 animate-spin" />
                      <span>A criar conta...</span>
                    </>
                  ) : (
                    <>
                      <span>Criar conta</span>
                      <ArrowRight className="h-4.5 w-4.5" />
                    </>
                  )}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-[#E2E8F0] dark:border-slate-800" />
                <span className="mx-3 shrink text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  OU CONTINUA COM
                </span>
                <div className="flex-grow border-t border-[#E2E8F0] dark:border-slate-800" />
              </div>

              <button
                type="button"
                disabled={signingIn}
                onClick={() => onAuthenticateWithGoogle()}
                className="min-h-[48px] w-full inline-flex items-center justify-center gap-3 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-65 px-5 py-3 text-sm font-semibold text-[#172B40] dark:text-slate-100 transition-colors cursor-pointer"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.95h5.56c-.24 1.27-.96 2.35-2.04 3.08l3.3 2.56c1.92-1.77 3.03-4.38 3.03-7.47 0-.72-.06-1.41-.19-2.12H12Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 22c2.75 0 5.06-.91 6.75-2.46l-3.3-2.56c-.91.61-2.08.97-3.45.97-2.65 0-4.9-1.79-5.71-4.2H2.88v2.64A10.17 10.17 0 0 0 12 22Z"
                  />
                  <path
                    fill="#4A90E2"
                    d="M6.29 13.75a6.12 6.12 0 0 1 0-3.5V7.61H2.88a10.18 10.18 0 0 0 0 8.78l3.41-2.64Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.05 3.02 14.74 2 12 2A10.17 10.17 0 0 0 2.88 7.61l3.41 2.64c.81-2.41 3.06-4.2 5.71-4.2Z"
                  />
                </svg>
                <span>Continuar com Google</span>
              </button>
            </div>
          )}

          {/* PASSWORD RECOVERY VIEW */}
          {mode === 'recover' && (
            <div className="space-y-5">
              <form
                onSubmit={handleForgotRequest}
                className="space-y-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-5"
              >
                <p className="text-xs font-semibold text-[#123D65] dark:text-sky-300 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>1. Solicitar código de recuperação</span>
                </p>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-[#64748B]" />
                  <input
                    type="email"
                    required
                    value={recoverEmail}
                    onChange={(e) => setRecoverEmail(e.target.value)}
                    placeholder="O seu e-mail registado"
                    className={inputCls}
                  />
                </div>
                <button
                  type="submit"
                  disabled={recoveryBusy}
                  className="min-h-[44px] w-full rounded-full border border-[#2583C5] text-[#123D65] dark:text-sky-300 px-4 py-2 text-xs font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                >
                  {recoveryBusy ? 'A processar...' : 'Pedir código de recuperação'}
                </button>
              </form>

              <form onSubmit={handleResetConfirm} className="space-y-3">
                <p className="text-xs font-semibold text-[#123D65] dark:text-sky-300">
                  2. Redefinir palavra-passe com código
                </p>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Código de recuperação"
                  className="w-full min-h-[46px] rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nova palavra-passe (8+ caracteres)"
                  className="w-full min-h-[46px] rounded-2xl border border-[#E2E8F0] dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-sm"
                />
                <button
                  type="submit"
                  disabled={recoveryBusy}
                  className="min-h-[46px] w-full rounded-full bg-gradient-to-r from-[#123D65] to-[#2583C5] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Atualizar palavra-passe
                </button>
              </form>
            </div>
          )}

          <div className="flex items-center justify-center gap-2 text-[11px] text-[#64748B] dark:text-slate-400">
            <ShieldCheck className="h-4 w-4 text-[#2583C5] shrink-0" />
            <span>Sessões encriptadas e dados privados por utilizador.</span>
          </div>
        </div>
      </main>

      <footer className="py-4 text-center text-xs text-[#64748B] dark:text-slate-500">
        River Radar · Angola · África · Internacional
      </footer>
    </div>
  );
};
