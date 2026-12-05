# Announcement & Message Manager 0.8.0

The private `/manager` panel has a fourteenth section, **Announcement & Message Manager**. It contains Send Message, Create Embed, Edit Published Message, Delete Published Message, Message History, Saved Templates and Announcement Settings. Standard Home, Back, Refresh and Close controls still apply.

## Configuration and release

1. Review the local patch, then commit, push and deploy it to the existing Render service. This fix requires no additional migration, runtime grants or environment variables on the configured database. Check `/readyz` before opening the Manager.
2. Run `npm run register:commands` from the released checkout with the configured guild credentials. This refreshes the existing guild commands with the announcement capabilities and log category.
3. Open **`/manager` → Announcement & Message Manager → Announcement Settings → Allowed channel IDs, separated by spaces**. Save the approved text or announcement channels and configure the staff log destination. Staff need View Channel in destinations they use. The bot needs View Channel, Send Messages, Embed Links and Read Message History. Mass-mention confirmation also requires Mention Everyone for both the staff actor and the bot in the destination.
4. Use `/config staff role:<role> capability:<capability> allow:True` to delegate the required capabilities to approved roles. `announcement.history` views publication history, `announcement.publish` publishes plain messages, `announcement.embed` publishes embed drafts, `announcement.edit` edits and `announcement.delete` deletes. `announcement.templates` manages custom templates, `announcement.settings` manages the allowlist and log destination, and `announcement.mentions` permits explicit mass-mention confirmation. Delegated announcement actions require no Administrator permission.

If **Send Message** or **Create Embed** shows no publication channels, open **Announcement Settings** from the same panel and verify the approved channel IDs. The picker only shows allowed channels the staff member can view and in which the bot can send messages and embeds. If `/config staff` displays only older capabilities after registration, reopen Discord's command picker and confirm the registration targeted the intended guild.

For a fresh database, the original v0.8.0 schema and runtime permissions are defined in [0004_announcements.sql](drizzle/0004_announcements.sql) and [grant-prime-bot.sql](drizzle/grant-prime-bot.sql).

## Manual Discord smoke test

1. Use a disposable channel and separate test staff and player accounts. Check that a normal player cannot open announcement management and a history-only staff member cannot publish. Revoke publish access after a preview and verify confirmation is rejected.
2. Select Send Message, choose an allowlisted channel, enter multiline Markdown and add an optional HTTPS image. Preview privately. Edit, preview again, then confirm. Verify the bot authored exactly one message. Try confirming twice. Try a channel outside the allowlist and confirm no message appears.
3. Build an embed with the content, body, media and footer forms. Add a field or button with an empty position, replace it by entering its one-based position, and remove it by leaving the value or URL blank at that position. Check an invalid URL, oversized draft, custom HEX or preset color, timestamp and HTTPS buttons. Preview before publishing. Confirm that normal publication suppresses mentions. Use the separate mass-mention confirmation only in a disposable test channel with authorized test roles.
4. Use Message History filters for channel ID, staff user ID and status. Open a published message, edit it from history, and try a direct same-guild link or message ID. Verify ordinary user and system messages fail lookup. Delete a test announcement after confirmation. Delete a different test announcement manually in Discord and refresh history with a bot that can read the channel.
5. Open Saved Templates. Select a built-in starter or start a blank template. Save a custom version, rename it with Save, duplicate it under a new name, then remove the custom copy. Open a fresh Manager session and verify the saved original is still present. A selected template can be used as the starting draft by choosing Create Embed or Send Message, matching its type.
6. Confirm the Announcement log shows publication, edit, deletion and configuration outcomes. Confirm the audit record stays after private success and error notices clear. Exercise EN, RU and AZ, Close and session expiry.

## Limits and recovery

- The composer accepts message text and HTTPS images. It does not upload Discord file attachments. Embed descriptions entered through the modal are limited to 4,000 characters. Discord limits the total embed text to 6,000 characters, fields to 25, and the link row to five buttons. [Discord message limits](https://docs.discord.com/developers/resources/message) · [Discord component reference](https://docs.discord.com/developers/components/reference)
- Drafts and previews live for the existing Manager session. Templates and publication history persist in PostgreSQL. Built-in templates are localized editable starters and are never sent automatically.
- Only messages created through this feature are eligible for edit or deletion. Existing bot posts are not adopted by message ID. When Discord confirms a tracked message is missing, history updates its status. If the bot cannot read message history, the last recorded status remains.
- A timeout or restart during a Discord write can leave an uncertain or in-progress record. The same confirmation cannot send again. Inspect the destination and audit before deciding whether to create a fresh announcement. Automatic replay and administrative reconciliation of ambiguous writes are outside this release.
