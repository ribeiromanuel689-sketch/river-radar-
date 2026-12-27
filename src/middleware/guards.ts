import type { NextFunction, Response } from 'express';
import { getOrCreateUser, recordSecurityAuditLog } from '../db/queries.ts';
import type { AuthRequest } from './auth.ts';

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Autenticação necessária.' });
      return;
    }
    const userRecord = await getOrCreateUser(
      req.user.uid,
      req.user.email ?? '',
      req.user.name,
    );
    if (userRecord.role !== 'admin') {
      await recordSecurityAuditLog(
        { uid: req.user.uid, email: req.user.email || 'unknown' },
        'ADMIN_ACCESS_DENIED',
        'route',
        req.path,
        `Tentativa não autorizada de acesso administrativo (${req.method} ${req.path})`,
      );
      res.status(403).json({
        error: 'Acesso restrito a administradores do River Radar.',
      });
      return;
    }
    next();
  } catch {
    res.status(500).json({ error: 'Erro ao verificar permissões administrativas.' });
  }
};

export const requireSecurityAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ error: 'Autenticação necessária.' });
      return;
    }
    const userRecord = await getOrCreateUser(
      req.user.uid,
      req.user.email ?? '',
      req.user.name,
    );
    if (userRecord.role !== 'admin' || !userRecord.securityAccess) {
      await recordSecurityAuditLog(
        { uid: req.user.uid, email: req.user.email || 'unknown' },
        'SECURITY_ACCESS_DENIED',
        'security_area',
        req.path,
        `Tentativa bloqueada de acesso à área exclusiva SEGURANÇA (${req.method} ${req.path}).`,
      );
      res.status(403).json({
        error:
          'Acesso negado: esta área exige autorização específica de Segurança concedida pela administração principal.',
      });
      return;
    }
    next();
  } catch {
    res.status(500).json({ error: 'Erro ao verificar autorização específica de segurança.' });
  }
};
