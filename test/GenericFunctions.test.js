'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
	validateSettings,
	buildPayload,
	parseExtraFields,
	explainStatus,
	statusFromError,
} = require('../dist/nodes/Fieldproxy/GenericFunctions.js');

test('validateSettings builds the webhook URL', () => {
	const r = validateSettings({
		host: 'acme.fieldproxy.ai',
		webhookPath: '/automation/hooks/acme/12',
	});
	assert.equal(r.ok, true);
	assert.equal(r.url, 'https://acme.fieldproxy.ai/automation/hooks/acme/12');
});

test('validateSettings normalises pasted values', () => {
	const r = validateSettings({
		host: ' HTTPS://Acme.Fieldproxy.ai/ ',
		webhookPath: 'https://acme.fieldproxy.ai/automation/hooks/acme/12/',
	});
	assert.equal(r.ok, true);
	assert.equal(r.url, 'https://acme.fieldproxy.ai/automation/hooks/acme/12');
	assert.equal(
		validateSettings({ host: 'acme.fieldproxy.ai', webhookPath: 'automation/hooks/acme/12' }).url,
		'https://acme.fieldproxy.ai/automation/hooks/acme/12',
	);
});

test('validateSettings refuses hosts outside fieldproxy.ai', () => {
	for (const host of [
		'',
		'evil.com',
		'fieldproxy.ai.evil.com',
		'acme.fieldproxy.ai:8443',
		'acme.fieldproxy.ai/x',
		'user@acme.fieldproxy.ai',
		'.fieldproxy.ai',
		'-bad.fieldproxy.ai',
		'evilfieldproxy.ai',
	]) {
		const r = validateSettings({ host, webhookPath: '/automation/hooks/acme/12' });
		assert.equal(r.ok, false, host);
		assert.equal(r.url, undefined);
	}
});

test('validateSettings refuses bad paths', () => {
	for (const webhookPath of [
		'',
		'/automation/hooks/acme',
		'/automation/hooks/acme/abc',
		'/other/acme/1',
		'/automation/hooks/a b/1',
	]) {
		assert.equal(
			validateSettings({ host: 'acme.fieldproxy.ai', webhookPath }).ok,
			false,
			webhookPath,
		);
	}
});

test('buildPayload maps fields, drops empties and adds n8n metadata', () => {
	const body = buildPayload(
		{
			customerName: ' Nathan Smith ',
			customerEmail: 'nathan@example.com',
			customerPhone: '',
			address: '1 Market St',
			summary: 'Boiler not heating',
			description: undefined,
			priority: 'high',
			jobType: 'Repair',
			preferredDate: '2026-12-09T09:00:00',
			externalId: 'FORM-1',
		},
		{},
		{
			workflowId: 'wf1',
			workflowName: 'Form to Fieldproxy',
			executionId: '42',
			sentAt: '2026-12-07T00:00:00.000Z',
		},
	);
	assert.deepEqual(body, {
		source: 'n8n',
		customer_name: 'Nathan Smith',
		customer_email: 'nathan@example.com',
		address: '1 Market St',
		summary: 'Boiler not heating',
		priority: 'high',
		job_type: 'Repair',
		preferred_date: '2026-12-09T09:00:00',
		external_id: 'FORM-1',
		n8n: {
			workflow_id: 'wf1',
			workflow_name: 'Form to Fieldproxy',
			execution_id: '42',
			sent_at: '2026-12-07T00:00:00.000Z',
		},
	});
});

test('buildPayload extra fields cannot override mapped fields or source', () => {
	const body = buildPayload(
		{ summary: 'Real summary' },
		{ source: 'spoof', summary: 'x', n8n: 'x', site_code: 'B12', asset: { id: 7 } },
	);
	assert.equal(body.source, 'n8n');
	assert.equal(body.summary, 'Real summary');
	assert.equal(typeof body.n8n, 'object');
	assert.equal(body.site_code, 'B12');
	assert.deepEqual(body.asset, { id: 7 });
	assert.match(body.n8n.sent_at, /^\d{4}-\d{2}-\d{2}T/);
});

test('parseExtraFields', () => {
	assert.deepEqual(parseExtraFields(undefined), { ok: true, value: {} });
	assert.deepEqual(parseExtraFields('{}'), { ok: true, value: {} });
	assert.deepEqual(parseExtraFields('{"a":1}').value, { a: 1 });
	assert.deepEqual(parseExtraFields({ a: 1 }).value, { a: 1 });
	assert.equal(parseExtraFields('{bad').ok, false);
	assert.equal(parseExtraFields('[1,2]').ok, false);
	assert.equal(parseExtraFields('"text"').ok, false);
});

test('explainStatus gives specific messages', () => {
	assert.match(explainStatus(401).message, /refused the webhook key/);
	assert.match(explainStatus(403).message, /refused the webhook key/);
	assert.match(explainStatus(404).message, /could not find that account/);
	assert.match(explainStatus(422).message, /rejected the job data/);
	assert.match(explainStatus(429).message, /Too many requests/);
	assert.match(explainStatus(503).message, /HTTP 503/);
	assert.match(explainStatus(undefined).message, /Could not reach/);
	assert.match(explainStatus(302).message, /unexpected status \(HTTP 302\)/);
});

test('statusFromError reads the common error shapes', () => {
	assert.equal(statusFromError({ httpCode: '401' }), 401);
	assert.equal(statusFromError({ response: { status: 404 } }), 404);
	assert.equal(statusFromError({ cause: { response: { status: 500 } } }), 500);
	assert.equal(statusFromError(new Error('ECONNREFUSED')), undefined);
	assert.equal(statusFromError(null), undefined);
});
