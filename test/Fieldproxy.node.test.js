'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Fieldproxy } = require('../dist/nodes/Fieldproxy/Fieldproxy.node.js');

const CREDS = {
	host: 'acme.fieldproxy.ai',
	webhookPath: '/automation/hooks/acme/12',
	webhookSecret: 'test-secret-value',
};

function context({ items, params = {}, creds = CREDS, respond, continueOnFail = false }) {
	const calls = [];
	const defaults = {
		resource: 'job',
		operation: 'create',
		summary: 'Boiler not heating',
		additionalFields: {
			customerName: 'Nathan Smith',
			address: '1 Market St',
			priority: 'high',
			externalId: 'FORM-1',
		},
		options: {},
	};
	const ctx = {
		calls,
		getInputData: () => items,
		getNodeParameter: (name, i, fallback) => {
			const p = typeof params === 'function' ? params(i) : params;
			if (name in p) return p[name];
			if (name in defaults) return defaults[name];
			return fallback;
		},
		getCredentials: async () => creds,
		getNode: () => ({
			name: 'Fieldproxy',
			type: 'n8n-nodes-fieldproxy-ai.fieldproxy',
			typeVersion: 1,
			parameters: {},
		}),
		getWorkflow: () => ({ id: 'wf1', name: 'Test workflow', active: false }),
		getExecutionId: () => 'exec1',
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: async function (credName, options) {
				calls.push({ credName, options });
				return respond(options, calls.length);
			},
		},
	};
	return ctx;
}

const node = new Fieldproxy();

test('description is wired to the credential and its test', () => {
	assert.equal(node.description.name, 'fieldproxy');
	assert.equal(node.description.credentials[0].name, 'fieldproxyWebhookApi');
});

test('only Summary is a top-level job field; the rest sit in Additional Fields', () => {
	const top = node.description.properties.map((p) => p.name);
	assert.deepEqual(top, ['resource', 'operation', 'summary', 'additionalFields', 'options']);
	const additional = node.description.properties.find((p) => p.name === 'additionalFields');
	assert.equal(additional.type, 'collection');
	assert.deepEqual(additional.options.map((o) => o.name).sort(), [
		'address',
		'customerEmail',
		'customerName',
		'customerPhone',
		'description',
		'externalId',
		'jobType',
		'preferredDate',
		'priority',
	]);
	const options = node.description.properties.find((p) => p.name === 'options');
	assert.deepEqual(options.options.map((o) => o.name), ['extraFields']);
});

test('Additional Fields produce the same payload keys as before', async () => {
	const ctx = context({
		items: [{ json: {} }],
		params: {
			additionalFields: {
				customerName: ' Nathan Smith ',
				customerEmail: 'nathan@example.com',
				customerPhone: '+1 415 555 0100',
				address: '1 Market St',
				description: 'No hot water',
				priority: 'urgent',
				jobType: 'Repair',
				preferredDate: '2026-12-10T09:00:00',
				externalId: 'FORM-1042',
			},
		},
		respond: () => ({ statusCode: 200, body: {} }),
	});
	await node.execute.call(ctx);
	const body = ctx.calls[0].options.body;
	const { n8n, ...rest } = body;
	assert.deepEqual(rest, {
		source: 'n8n',
		customer_name: 'Nathan Smith',
		customer_email: 'nathan@example.com',
		customer_phone: '+1 415 555 0100',
		address: '1 Market St',
		summary: 'Boiler not heating',
		description: 'No hot water',
		priority: 'urgent',
		job_type: 'Repair',
		preferred_date: '2026-12-10T09:00:00',
		external_id: 'FORM-1042',
	});
	assert.equal(n8n.workflow_id, 'wf1');
});

test('empty Additional Fields send only the summary', async () => {
	const ctx = context({
		items: [{ json: {} }],
		params: { additionalFields: {} },
		respond: () => ({ statusCode: 200, body: {} }),
	});
	await node.execute.call(ctx);
	const { n8n, ...rest } = ctx.calls[0].options.body;
	assert.deepEqual(rest, { source: 'n8n', summary: 'Boiler not heating' });
});

test('sends one POST per item and returns the response', async () => {
	const ctx = context({
		items: [{ json: {} }, { json: {} }],
		params: (i) => ({ summary: `Job ${i}` }),
		respond: () => ({ statusCode: 202, body: { accepted: true } }),
	});
	const [out] = await node.execute.call(ctx);
	assert.equal(ctx.calls.length, 2);
	const { credName, options } = ctx.calls[0];
	assert.equal(credName, 'fieldproxyWebhookApi');
	assert.equal(options.method, 'POST');
	assert.equal(options.url, 'https://acme.fieldproxy.ai/automation/hooks/acme/12');
	assert.equal(options.ignoreHttpStatusErrors, true);
	assert.equal(options.body.source, 'n8n');
	assert.equal(options.body.summary, 'Job 0');
	assert.equal(ctx.calls[1].options.body.summary, 'Job 1');
	assert.equal(options.body.n8n.workflow_id, 'wf1');
	assert.equal(out.length, 2);
	assert.equal(out[0].json.success, true);
	assert.equal(out[0].json.statusCode, 202);
	assert.deepEqual(out[0].json.response, { accepted: true });
	assert.deepEqual(out[1].pairedItem, { item: 1 });
});

test('401 gives the webhook key message', async () => {
	const ctx = context({
		items: [{ json: {} }],
		respond: () => ({
			statusCode: 401,
			body: { message: "no enabled webhook rule with that id, or the secret didn't match" },
		}),
	});
	await assert.rejects(node.execute.call(ctx), (err) => {
		assert.match(err.message, /refused the webhook key/);
		assert.match(err.description, /Webhook Key/);
		assert.equal(err.httpCode, '401');
		return true;
	});
});

test('404 gives the account message', async () => {
	const ctx = context({
		items: [{ json: {} }],
		respond: () => ({ statusCode: 404, body: { message: 'unknown tenant' } }),
	});
	await assert.rejects(node.execute.call(ctx), /could not find that account/);
});

test('500 and network errors are explained', async () => {
	const ctx = context({
		items: [{ json: {} }],
		respond: () => ({ statusCode: 500, body: 'oops' }),
	});
	await assert.rejects(node.execute.call(ctx), /HTTP 500/);
	const ctx2 = context({
		items: [{ json: {} }],
		respond: () => {
			throw Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
		},
	});
	// n8n replaces the message for DNS / connection errors with its standard wording.
	await assert.rejects(node.execute.call(ctx2), /connection cannot be established|Could not reach/);
});

test('continueOnFail returns an error item and keeps going', async () => {
	const ctx = context({
		items: [{ json: {} }, { json: {} }],
		continueOnFail: true,
		respond: (_o, n) => (n === 1 ? { statusCode: 401, body: {} } : { statusCode: 202, body: {} }),
	});
	const [out] = await node.execute.call(ctx);
	assert.equal(out[0].json.success, false);
	assert.match(out[0].json.error, /refused the webhook key/);
	assert.equal(out[1].json.success, true);
});

test('bad credential host is refused before any request', async () => {
	const ctx = context({
		items: [{ json: {} }],
		creds: { ...CREDS, host: 'evil.example.com' },
		respond: () => ({ statusCode: 202 }),
	});
	await assert.rejects(node.execute.call(ctx), /not set up correctly/);
	assert.equal(ctx.calls.length, 0);
});

test('empty summary and bad extra fields are refused', async () => {
	const ctx = context({
		items: [{ json: {} }],
		params: { summary: '  ' },
		respond: () => ({ statusCode: 202 }),
	});
	await assert.rejects(node.execute.call(ctx), /Summary is empty/);
	const ctx2 = context({
		items: [{ json: {} }],
		params: { options: { extraFields: '{nope' } },
		respond: () => ({ statusCode: 202 }),
	});
	await assert.rejects(node.execute.call(ctx2), /valid JSON/);
	assert.equal(ctx.calls.length + ctx2.calls.length, 0);
});

test('extra fields are sent', async () => {
	const ctx = context({
		items: [{ json: {} }],
		params: { options: { extraFields: '{"site_code":"B12"}' } },
		respond: () => ({ statusCode: 202, body: {} }),
	});
	await node.execute.call(ctx);
	assert.equal(ctx.calls[0].options.body.site_code, 'B12');
});

test('credential has a request test against /health', () => {
	const {
		FieldproxyWebhookApi,
	} = require('../dist/credentials/FieldproxyWebhookApi.credentials.js');
	const cred = new FieldproxyWebhookApi();
	assert.equal(cred.test.request.url, '/health');
	assert.equal(cred.test.request.method, 'GET');
	assert.match(cred.test.request.baseURL, /\$credentials\.host/);
	assert.equal(cred.test.rules, undefined);
	assert.equal(
		cred.authenticate.properties.headers['x-automation-secret'],
		'={{$credentials.webhookSecret}}',
	);
});
