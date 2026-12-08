BEGIN;
GRANT USAGE ON SCHEMA prime_manager TO prime_bot;

GRANT SELECT, INSERT ON TABLE
  prime_manager.guild_settings,
  prime_manager.staff_policies,
  prime_manager.role_policies,
  prime_manager.log_destinations,
  prime_manager.management_operations,
  prime_manager.temporary_assignments,
  prime_manager.audit_events
TO prime_bot;

GRANT UPDATE (next_case) ON prime_manager.guild_settings TO prime_bot;
GRANT UPDATE (allowed) ON prime_manager.staff_policies TO prime_bot;
GRANT UPDATE (assignable, protected) ON prime_manager.role_policies TO prime_bot;
GRANT UPDATE (channel_id) ON prime_manager.log_destinations TO prime_bot;
GRANT UPDATE (status, updated_at, result, data, expires_at)
  ON prime_manager.management_operations TO prime_bot;
GRANT UPDATE (status, updated_at, expires_at, retry_at, retries, revoked_by, revocation_reason, revoked_at, result)
  ON prime_manager.temporary_assignments TO prime_bot;
GRANT UPDATE (delivery, delivery_attempts, next_delivery_at) ON prime_manager.audit_events TO prime_bot;

GRANT SELECT, INSERT ON TABLE
  prime_manager.logging_policies,
  prime_manager.gateway_logs,
  prime_manager.entrance_settings,
  prime_manager.entrance_messages
TO prime_bot;
GRANT UPDATE (enabled, retention_days, language) ON prime_manager.logging_policies TO prime_bot;
GRANT UPDATE (delivery, attempts, next_attempt) ON prime_manager.gateway_logs TO prime_bot;
GRANT DELETE ON prime_manager.gateway_logs TO prime_bot;
GRANT UPDATE (config) ON prime_manager.entrance_settings TO prime_bot;
GRANT UPDATE (message_id, state, updated_at) ON prime_manager.entrance_messages TO prime_bot;

GRANT SELECT, INSERT ON prime_manager.announcement_messages, prime_manager.announcement_settings TO prime_bot;
GRANT UPDATE (message_id, draft, status, published_at, edited_at, editor_id, deleted_at, deleter_id, revision)
  ON prime_manager.announcement_messages TO prime_bot;
GRANT UPDATE (channels) ON prime_manager.announcement_settings TO prime_bot;
GRANT SELECT, INSERT, DELETE ON prime_manager.announcement_templates TO prime_bot;
GRANT UPDATE (name, draft, updated_at) ON prime_manager.announcement_templates TO prime_bot;

GRANT SELECT, INSERT ON prime_manager.automod_policies, prime_manager.automod_incidents TO prime_bot;
GRANT UPDATE (revision, policy) ON prime_manager.automod_policies TO prime_bot;
GRANT UPDATE (status, review, point, deleted, warned, timed_out, operation_id, case_number, evidence, evidence_until)
  ON prime_manager.automod_incidents TO prime_bot;

GRANT SELECT, INSERT ON prime_manager.verification_registrations, prime_manager.verification_history, prime_manager.verification_settings, prime_manager.verification_sessions TO prime_bot;
GRANT UPDATE (nickname, username, source, official_account_id, status, joined_at, retry_at, created_at, updated_at)
  ON prime_manager.verification_registrations TO prime_bot;
GRANT UPDATE (enabled) ON prime_manager.verification_settings TO prime_bot;
GRANT UPDATE (key, phase, expires_at, created_at), DELETE ON prime_manager.verification_sessions TO prime_bot;
GRANT SELECT, INSERT, DELETE ON prime_manager.web_auth_records TO prime_bot;
GRANT SELECT, INSERT, DELETE ON prime_manager.web_member_policies TO prime_bot;
GRANT UPDATE (allowed) ON prime_manager.web_member_policies TO prime_bot;
GRANT SELECT, INSERT ON prime_manager.platform_staff TO prime_bot;
GRANT UPDATE (title, role_id, status, web, bot, expires_at, note, first_login_at, last_login_at) ON prime_manager.platform_staff TO prime_bot;
GRANT SELECT, INSERT, DELETE ON prime_manager.platform_staff_roles TO prime_bot;
GRANT UPDATE (name, description, color, grants) ON prime_manager.platform_staff_roles TO prime_bot;

-- DELETE is limited to expirable passive logs, saved templates and short-lived verification sessions.
-- Case numbering uses the guild_settings row. UUIDs use gen_random_uuid().
-- No sequence grants are required. Retain the existing language_preferences grants.
COMMIT;
