# API channel delivery receipts

For tracked outbound messages, the signed `message_created` callback contains a
`deliveryCorrelation` string. Store it with the delivery and send it unchanged
as `callbackData` to `POST /v1/channels/api/delivery-status` along with the
provider's `messageId`, `status`, and `timestamp`. Authenticate with the
Bearer token for the same API inbox.

`delivered`, `read`, and `failed` report the provider's outcome. The correlation
identifies one message, attempt, and part; it is not an authentication credential.
The worker checks the message workspace, inbox, current attempt, and part.
The integration queue retries missing messages or parts and revision conflicts
up to 12 times at five-second intervals. HTTP 204 acknowledges enqueueing, not
successful application: mismatched inboxes, attempts, parts, and provider IDs
are ignored. Malformed correlation strings are rejected at the endpoint.

Older clients can omit `callbackData`; the endpoint returns 204 but does not
update delivery state. A callback without `deliveryCorrelation` cannot be
tracked. In particular, flow-step callbacks currently lack the message and
attempt context needed to produce it. Supporting them requires the flow sender
to pass the persisted delivery-tracking context to `sendFlowStep`.

The receipt timestamp is not currently used as a conversation read marker.
The separate `/v1/channels/api/read` endpoint handles contact-level reads.
Failed receipts retain valid provider codes, messages, and safe scalar details.
Potential credentials and personal data are redacted, nested details are omitted,
and field lengths are bounded.
