import type {
	ICredentialsDecrypted,
	ICredentialTestFunctions,
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeCredentialTestResult,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	buildPayload,
	explainStatus,
	parseExtraFields,
	statusFromError,
	validateSettings,
} from './GenericFunctions';
import type { JobFields } from './GenericFunctions';

// Programmatic style rather than declarative: the node checks the credential's host
// (it must be a *.fieldproxy.ai host) before sending, builds one JSON body from many
// optional fields plus free-form extra fields, and maps Fieldproxy's 401 / 404
// answers to specific messages. Those steps are plain functions in GenericFunctions.ts
// that are unit tested on their own.

export class Fieldproxy implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Fieldproxy',
		name: 'fieldproxy',
		icon: {
			light: 'file:../../icons/fieldproxy.svg',
			dark: 'file:../../icons/fieldproxy.dark.svg',
		},
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send jobs to Fieldproxy field service management for dispatch',
		defaults: {
			name: 'Fieldproxy',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'fieldproxyWebhookApi',
				required: true,
				testedBy: 'fieldproxyWebhookApiTest',
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Job', value: 'job' }],
				default: 'job',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['job'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						description: 'Send a new job to Fieldproxy for dispatch',
						action: 'Create job',
					},
				],
				default: 'create',
			},
			{
				displayName: 'Summary',
				name: 'summary',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. Boiler not heating',
				description: 'Short title of the job, as dispatchers will see it',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Customer Name',
				name: 'customerName',
				type: 'string',
				default: '',
				placeholder: 'e.g. Nathan Smith',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Customer Email',
				name: 'customerEmail',
				type: 'string',
				default: '',
				placeholder: 'e.g. nathan@example.com',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Customer Phone',
				name: 'customerPhone',
				type: 'string',
				default: '',
				placeholder: 'e.g. +1 415 555 0100',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Address',
				name: 'address',
				type: 'string',
				default: '',
				placeholder: 'e.g. 1 Market St, San Francisco, CA 94105',
				description: 'Where the work happens',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				placeholder: 'e.g. No hot water since this morning. Side gate code 4521.',
				description: 'Full details for the technician',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Priority',
				name: 'priority',
				type: 'options',
				options: [
					{ name: 'High', value: 'high' },
					{ name: 'Low', value: 'low' },
					{ name: 'Medium', value: 'medium' },
					{ name: 'Not Set', value: '' },
					{ name: 'Urgent', value: 'urgent' },
				],
				default: '',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Job Type',
				name: 'jobType',
				type: 'string',
				default: '',
				placeholder: 'e.g. Repair',
				description: 'The kind of work, using the job type names in your Fieldproxy account',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Preferred Date',
				name: 'preferredDate',
				type: 'dateTime',
				default: '',
				description:
					'When the customer would like the visit. Dispatchers see it when they schedule the job.',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'External ID',
				name: 'externalId',
				type: 'string',
				default: '',
				placeholder: 'e.g. FORM-1042',
				description:
					'The ID of the record in the source system (form entry, ticket, row). Fieldproxy rules can use it to avoid duplicate jobs.',
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['job'], operation: ['create'] } },
				options: [
					{
						displayName: 'Extra Fields (JSON)',
						name: 'extraFields',
						type: 'json',
						default: '{}',
						description:
							'More fields to send as top-level JSON keys, for fields your Fieldproxy rule maps (for example a site code or asset ID)',
					},
				],
			},
		],
	};

	methods = {
		credentialTest: {
			// A real request would create a job in Fieldproxy, so the test checks the host,
			// path and key format only. Fieldproxy checks the key when the first job is sent.
			async fieldproxyWebhookApiTest(
				this: ICredentialTestFunctions,
				credential: ICredentialsDecrypted,
			): Promise<INodeCredentialTestResult> {
				const data = credential.data ?? {};
				const settings = validateSettings({ host: data.host, webhookPath: data.webhookPath });
				const key = String(data.webhookSecret ?? '').trim();
				const errors = [...settings.errors];
				if (!key) errors.push('Enter the webhook key.');
				else if (/\s/.test(key)) errors.push('The webhook key cannot contain spaces.');
				if (errors.length) return { status: 'Error', message: errors.join(' ') };
				return {
					status: 'OK',
					message:
						'Host and path look right. Fieldproxy checks the key when the first job is sent.',
				};
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const credentials = await this.getCredentials('fieldproxyWebhookApi');
		const settings = validateSettings({
			host: credentials.host,
			webhookPath: credentials.webhookPath,
		});
		if (!settings.ok || !settings.url) {
			throw new NodeOperationError(
				this.getNode(),
				'The Fieldproxy credential is not set up correctly',
				{
					description: settings.errors.join(' '),
				},
			);
		}

		const workflow = this.getWorkflow();
		const executionId = this.getExecutionId();

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				if (resource !== 'job' || operation !== 'create') {
					throw new NodeOperationError(
						this.getNode(),
						`The operation "${operation}" is not supported for "${resource}"`,
						{ itemIndex: i },
					);
				}

				const fields: JobFields = {
					summary: this.getNodeParameter('summary', i, '') as string,
					customerName: this.getNodeParameter('customerName', i, '') as string,
					customerEmail: this.getNodeParameter('customerEmail', i, '') as string,
					customerPhone: this.getNodeParameter('customerPhone', i, '') as string,
					address: this.getNodeParameter('address', i, '') as string,
					description: this.getNodeParameter('description', i, '') as string,
					priority: this.getNodeParameter('priority', i, '') as string,
					jobType: this.getNodeParameter('jobType', i, '') as string,
					preferredDate: this.getNodeParameter('preferredDate', i, '') as string,
					externalId: this.getNodeParameter('externalId', i, '') as string,
				};
				if (!fields.summary || !String(fields.summary).trim()) {
					throw new NodeOperationError(this.getNode(), 'Summary is empty', {
						itemIndex: i,
						description: 'Map a value to Summary so the job has a title in Fieldproxy.',
					});
				}

				const options = this.getNodeParameter('options', i, {}) as IDataObject;
				const extra = parseExtraFields(options.extraFields);
				if (!extra.ok) {
					throw new NodeOperationError(
						this.getNode(),
						extra.error ?? 'Extra Fields are not valid',
						{
							itemIndex: i,
						},
					);
				}

				const body = buildPayload(fields, extra.value, {
					workflowId: workflow.id,
					workflowName: workflow.name,
					executionId,
				});

				const request: IHttpRequestOptions = {
					method: 'POST',
					url: settings.url,
					body,
					json: true,
					returnFullResponse: true,
					ignoreHttpStatusErrors: true,
					timeout: 15000,
				};

				let response: { statusCode?: number; body?: unknown };
				try {
					response = (await this.helpers.httpRequestWithAuthentication.call(
						this,
						'fieldproxyWebhookApi',
						request,
					)) as { statusCode?: number; body?: unknown };
				} catch (error) {
					const explained = explainStatus(statusFromError(error));
					throw new NodeApiError(this.getNode(), error as JsonObject, {
						itemIndex: i,
						message: explained.message,
						description: explained.description,
					});
				}

				const statusCode = response.statusCode ?? 0;
				if (statusCode < 200 || statusCode >= 300) {
					const explained = explainStatus(statusCode);
					const responseBody =
						response.body && typeof response.body === 'object'
							? (response.body as JsonObject)
							: { body: response.body === undefined ? null : String(response.body) };
					throw new NodeApiError(this.getNode(), responseBody, {
						itemIndex: i,
						httpCode: String(statusCode),
						message: explained.message,
						description: explained.description,
					});
				}

				returnData.push({
					json: {
						success: true,
						statusCode,
						response: (response.body ?? null) as IDataObject | null,
						sent: body as IDataObject,
					},
					pairedItem: { item: i },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { success: false, error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				// Both constructors hand back an error that is already of their own type unchanged.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
