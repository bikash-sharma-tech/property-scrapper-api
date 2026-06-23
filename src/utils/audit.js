import { AuditLog } from "../models/AuditLog.js";

export const createAuditLog = async ({
  organizationId = null,
  actorUserId = null,
  entityType,
  entityId,
  action,
  payload = {}
}) =>
  AuditLog.create({
    organizationId,
    actorUserId,
    entityType,
    entityId,
    action,
    payload
  });
