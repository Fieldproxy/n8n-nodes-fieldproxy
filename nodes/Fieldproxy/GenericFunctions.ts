// Pure helpers for the Fieldproxy node. They have no n8n imports so they can be
// unit tested on their own.

export const WEBHOOK_PATH_RE = /^\/automation\/hooks\/[A-Za-z0-9_-]{1,64}\/[0-9]{1,10}$/;
const HOST_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export interface WebhookSettings {
	host: string;
	webhookPath: string;
}

export interface SettingsResult {
	ok: boolean;
	errors: string[];
	url?: string;
}

/** Normalise and check the host and path from the credential. Returns the webhook URL. */
export function validateSettings(input: { host?: unknown; webhookPath?: unknown }): SettingsResult {
	const errors: string[] = [];
	let host = String(input.host ?? '')
		.trim()
		.toLowerCase();
	host = host.replace(/^https?:\/\//, '').replace(/\/+$/, '');
	let path = String(input.webhookPath ?? '').trim();

	if (!host) {
		errors.push('Enter your Fieldproxy host in the credential.');
	} else if (/[/:?#@\s]/.test(host)) {
		errors.push(
			'The host must be a host name only, like yourcompany.fieldproxy.ai (no path or port).',
		);
	} else if (!host.endsWith('.fieldproxy.ai') || host === '.fieldproxy.ai') {
		errors.push('The host must end with .fieldproxy.ai.');
	} else if (!host.split('.').every((label) => HOST_LABEL_RE.test(label))) {
		errors.push('The host name is not valid.');
	}

	// Accept a full URL pasted into the path field and keep only the path.
	const pasted = /^https?:\/\/[^/]+(\/[^?#]*)/i.exec(path);
	if (pasted) path = pasted[1];
	if (path && !path.startsWith('/')) path = `/${path}`;
	path = path.replace(/\/+$/, '');
	if (!path) {
		errors.push('Enter the webhook path in the credential.');
	} else if (!WEBHOOK_PATH_RE.test(path)) {
		errors.push('The webhook path must look like /automation/hooks/<org>/<rule ID>.');
	}

	if (errors.length) return { ok: false, errors };
	return { ok: true, errors, url: `https://${host}${path}` };
}

export interface JobFields {
	customerName?: string;
	customerEmail?: string;
	customerPhone?: string;
	address?: string;
	summary?: string;
	description?: string;
	priority?: string;
	jobType?: string;
	preferredDate?: string;
	externalId?: string;
}

const FIELD_KEYS: Array<[keyof JobFields, string]> = [
	['customerName', 'customer_name'],
	['customerEmail', 'customer_email'],
	['customerPhone', 'customer_phone'],
	['address', 'address'],
	['summary', 'summary'],
	['description', 'description'],
	['priority', 'priority'],
	['jobType', 'job_type'],
	['preferredDate', 'preferred_date'],
	['externalId', 'external_id'],
];

const RESERVED = new Set(['source', 'n8n', ...FIELD_KEYS.map(([, key]) => key)]);

export interface PayloadMeta {
	workflowId?: string;
	workflowName?: string;
	executionId?: string;
	sentAt?: string;
}

/**
 * Build the JSON body sent to the Fieldproxy rule. Empty fields are left out.
 * Extra fields never override the mapped fields, `source` or `n8n`.
 */
export function buildPayload(
	fields: JobFields,
	extra: Record<string, unknown> = {},
	meta: PayloadMeta = {},
): Record<string, unknown> {
	const body: Record<string, unknown> = { source: 'n8n' };
	for (const [name, key] of FIELD_KEYS) {
		const value = fields[name];
		if (value === undefined || value === null) continue;
		const text = String(value).trim();
		if (text !== '') body[key] = text;
	}
	for (const [key, value] of Object.entries(extra)) {
		if (!RESERVED.has(key) && value !== undefined) body[key] = value;
	}
	body.n8n = {
		workflow_id: meta.workflowId ?? null,
		workflow_name: meta.workflowName ?? null,
		execution_id: meta.executionId ?? null,
		sent_at: meta.sentAt ?? new Date().toISOString(),
	};
	return body;
}

export interface ExtraFieldsResult {
	ok: boolean;
	value: Record<string, unknown>;
	error?: string;
}

/** Parse the "Extra Fields (JSON)" option. */
export function parseExtraFields(value: unknown): ExtraFieldsResult {
	if (value === undefined || value === null || value === '') return { ok: true, value: {} };
	let parsed: unknown = value;
	if (typeof value === 'string') {
		try {
			parsed = JSON.parse(value);
		} catch {
			return {
				ok: false,
				value: {},
				error: 'Extra Fields must be valid JSON, like {"site_code": "B12"}.',
			};
		}
	}
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		return {
			ok: false,
			value: {},
			error: 'Extra Fields must be a JSON object, like {"site_code": "B12"}.',
		};
	}
	return { ok: true, value: parsed as Record<string, unknown> };
}

export interface ErrorExplanation {
	message: string;
	description: string;
}

/** Turn an HTTP status from Fieldproxy into a message the user can act on. */
export function explainStatus(status: number | undefined): ErrorExplanation {
	if (status === 401 || status === 403) {
		return {
			message: 'Fieldproxy refused the webhook key',
			description:
				'Check the Webhook Key and Webhook Path in the Fieldproxy Webhook API credential, and that the receiving rule is turned on in Fieldproxy.',
		};
	}
	if (status === 404) {
		return {
			message: 'Fieldproxy could not find that account',
			description:
				'The org name in the Webhook Path is not a Fieldproxy account on this host. Check the Host and Webhook Path in the credential.',
		};
	}
	if (status === 400 || status === 413 || status === 422) {
		return {
			message: `Fieldproxy rejected the job data (HTTP ${status})`,
			description: 'Check the fields you mapped. If it keeps failing, contact Fieldproxy support.',
		};
	}
	if (status === 429) {
		return {
			message: 'Too many requests to Fieldproxy',
			description: 'Wait a minute and run the workflow again, or add a Wait node between items.',
		};
	}
	if (status !== undefined && status >= 500) {
		return {
			message: `Fieldproxy had a problem (HTTP ${status})`,
			description: 'Try again in a few minutes. If it keeps failing, contact Fieldproxy support.',
		};
	}
	if (status === undefined) {
		return {
			message: 'Could not reach your Fieldproxy host',
			description: 'Check the Host in the Fieldproxy Webhook API credential and your network.',
		};
	}
	return {
		message: `Fieldproxy answered with an unexpected status (HTTP ${status})`,
		description: 'Contact Fieldproxy support if this keeps happening.',
	};
}

/** Pull an HTTP status code out of whatever error the n8n request helper threw. */
export function statusFromError(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined;
	const e = error as Record<string, unknown>;
	const candidates: unknown[] = [
		e.httpCode,
		e.statusCode,
		e.status,
		(e.response as Record<string, unknown> | undefined)?.status,
		(e.response as Record<string, unknown> | undefined)?.statusCode,
		(e.cause as Record<string, unknown> | undefined)?.status,
		(
			(e.cause as Record<string, unknown> | undefined)?.response as
				| Record<string, unknown>
				| undefined
		)?.status,
	];
	for (const candidate of candidates) {
		const n = typeof candidate === 'string' ? Number(candidate) : candidate;
		if (typeof n === 'number' && Number.isInteger(n) && n >= 100 && n < 600) return n;
	}
	return undefined;
}
