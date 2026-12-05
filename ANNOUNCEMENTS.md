# Professional Embed Studio 0.9.0

Open **Announcement Studio** in the private `/manager` panel. The Studio shows the actions available to the staff member.

| Studio home              | Workflow                                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Create Message           | Select a channel, compose multiline Markdown, optionally add an image, then preview and publish.                        |
| Create Embed             | Select a channel, then customize the body, color, media, footer, fields and link buttons.                               |
| Information Panels       | Start a bilingual links panel or channel directory. Update published panels from their original records.                |
| Edit Published Message   | Find a tracked message by ID or same-guild Discord link, revise it privately and confirm the update.                    |
| Delete Published Message | Find a tracked message, check the original and confirm deletion.                                                        |
| Publication History      | Filter by channel, staff member, type or status. Open a record to view, edit, delete or duplicate it.                   |
| Template Library         | Start with one of 15 presets or a blank template. Save, rename with Save, duplicate, delete or reuse a custom template. |
| Studio Settings          | Manage allowed channels, the announcement log destination and role capabilities.                                        |

## Compose and publish

- Use the body form for the title, clickable title URL and Markdown description. Use the content form for text outside the embed. The color picker offers nine presets, a custom HEX value and a clear option.
- Select a field by name to edit, remove, reorder or change its layout. Select a link button by label to edit its HTTPS URL, label and optional emoji. Footer controls set the footer, timestamp and optional Prime Tanki eSports branding.
- Use **Media** for HTTPS images, thumbnails and icons. **Upload image** accepts PNG, JPEG and WebP for the main image, up to 256 KiB and 4096 × 4096 pixels. The bot needs **Attach Files** in the destination. Image bytes persist in the stored draft so saved templates and published drafts remain editable.
- For an information panel, open the field manager, select a section and open **Manage Entries**. Enter real website destinations for links. For a directory, select a server channel and optionally add English and Russian descriptions. Section order and layout are editable. Each section supports up to 25 entries within Discord's 1,024-character field limit.
- The private preview updates while you work. Select **Preview** to review the channel, staff account, publication type and mention status. Continue editing, change the channel, cancel or publish. Enable mass mentions explicitly on the review screen, then select **Publish**. The default suppresses mentions.
- Edit a published panel through its original record to retain its message ID, publishing staff member and audit trail. Duplicate a record to create a fresh draft. Detected external changes block edits and deletion.

## Permissions and storage

Staff need **View Channel** in their destinations. The bot needs **View Channel**, **Send Messages**, **Embed Links** and **Read Message History**. Mass mentions require **Mention Everyone** for staff and bot in the destination plus the staff capability.

| Capability               | Access                                            |
| ------------------------ | ------------------------------------------------- |
| `announcement.publish`   | Publish plain messages                            |
| `announcement.embed`     | Publish embeds and information panels             |
| `announcement.history`   | Browse and inspect publication records            |
| `announcement.edit`      | Update tracked announcements                      |
| `announcement.delete`    | Delete tracked announcements                      |
| `announcement.templates` | Manage custom templates                           |
| `announcement.settings`  | Manage publication channels and announcement logs |
| `announcement.mentions`  | Enable mass mentions on the confirmation screen   |

The guild owner or an administrator can set role policies. The Studio rechecks current authorization on submission and on publication. Drafts expire with the Manager session. Templates, tracked messages and audit records persist in PostgreSQL.

## Release and rollback

1. With the Node.js version pinned in `.node-version`, run `npm ci`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run build`.
2. After explicit production approval, commit and push the reviewed changes to the existing Render deploy branch. Deploy one instance with build command `npm ci --include=dev && npm run build` and start command `npm start`.
3. Verify `/healthz` and `/readyz`, then run the approved Discord smoke test. The existing `/manager` registration, database schema, runtime grants and environment settings support this upgrade.
4. For a fresh or pre-v0.8 database, apply the existing [announcement migration](drizzle/0004_announcements.sql) and [runtime grants](drizzle/grant-prime-bot.sql) under the normal migration approval process.
5. To roll back, redeploy the previous Render release and keep the database and audit rows. Earlier Studio versions cannot render or save all v0.9.0 draft properties. Restore v0.9.0 to manage those drafts fully.

## Manual Discord smoke test

1. In an approved disposable channel, test with the guild owner, delegated staff and an ordinary member. Check EN, RU and AZ controls, stale buttons and replayed modal submissions. Revoke a capability during composition and confirm the next change or publication is denied.
2. Compose a plain message and an embed. Check HTTPS media, native upload and an invalid upload, color presets and HEX, title and author links, field layouts and ordering, branding, timestamp and emoji link buttons. Confirm that Studio controls stay private.
3. Publish with mentions suppressed. Double-click confirmation and verify one public message. Separately test explicit mass mentions with approved accounts. Change the destination from confirmation and verify the new channel.
4. Publish bilingual links and channel panels. Reorder entries, open hyperlinks and mentions as a reader, and update both originals. Check that their message IDs and publisher attribution stay the same.
5. Test the four history filters, duplicate a record, edit a v0.8 announcement and confirm deletion of a disposable announcement. Check rejection of unrelated messages and tracked messages changed externally. Open a record for a message deleted outside the Studio and check its missing status.
6. Create, rename, duplicate, reuse and delete a template. Reopen the Studio to verify persistence. Check announcement log delivery and audit records for publication, edit, deletion, settings and policy changes.

Discord controls the exact layout of inline fields across clients. The embed description modal supports 4,000 characters. Open a publication's details to refresh its missing status. An interrupted Discord write can leave a pending or uncertain record. Inspect the destination and audit before creating a new publication.

[Discord message and attachment limits](https://docs.discord.com/developers/resources/message) · [Discord modal and component reference](https://docs.discord.com/developers/components/reference)
