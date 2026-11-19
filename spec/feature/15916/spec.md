# Specification: Collapsible conversation panels

## Ticket
- **URL**: https://redmine.fibrazo.com.co/issues/15916
- **Tracker**: Feature
- **Priority**: Normal
- **Goal**: Give the conversation more room by independently collapsing the navigation sidebar and contact panel.
- **Design**: [Paneles laterales: extender y contraer](https://www.figma.com/design/YkSeUiRk5ZobmfgG90EP31/Chatbotx?node-id=599-37812)

## Problem
The contact panel cannot be collapsed, and the navigation sidebar currently restores its state from a cookie. Agents need more space for conversations without losing the inbox list, and both side panels must start expanded after a page refresh.

## Acceptance Criteria
- [ ] The conversation list remains visible in all four combinations of sidebar and contact panel states.
- [ ] The navigation arrow switches between expanded labels and an icon-only sidebar.
- [ ] A button on the contact panel edge collapses it.
- [ ] The collapsed contact panel displays an expand button, the active contact's initials and a vertical, translated contact-details label.
- [ ] The expand button restores the contact panel and its data.
- [ ] The chat uses the freed space without clipping messages or controls.
- [ ] A page refresh opens both panels expanded; their collapsed states are not restored.
- [ ] Controls have accessible names and work with the keyboard.

## Skills & Rules
- `builder-ui-i18n`, `modern-web-guidance`, `testing-workflow`, and Figma design-to-code guidance.
- Use translated user-facing strings and follow the existing RTL conventions.
- Keep code comments short and precise; do not reference ticket identifiers. Remove such references encountered in files changed for this feature.

## Do's and Don'ts
- Reuse existing sidebar, avatar and resizable-panel components where suitable.
- Preserve the conversation list, existing chat functionality and contact data behavior.
- Avoid changing navigation behavior outside the required scope without approval.
- Do not add a database, API, dependency or persistent preference for these states.
- Do not redesign unrelated parts of the inbox.

## Design and Verification Notes
- The Figma section includes expanded and collapsed panel states; its collapsed contact rail is 56 px wide in the supplied design metadata.
- The Figma tool returned a large structural response without a screenshot; a subsequent screenshot request hit the seat's call limit. Visual review remains pending.
- Verify the four panel combinations, refresh behavior, keyboard controls, no selected conversation, long messages, and available screen widths.

## Docs to Update
- `docs/context/inbox/collapsible-panels.md` when closing the iteration.
