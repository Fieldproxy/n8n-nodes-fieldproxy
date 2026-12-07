import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class FieldproxyWebhookApi implements ICredentialType {
	name = 'fieldproxyWebhookApi';

	displayName = 'Fieldproxy Webhook API';

	icon: Icon = { light: 'file:../icons/fieldproxy.svg', dark: 'file:../icons/fieldproxy.dark.svg' };

	documentationUrl =
		'https://github.com/Fieldproxy/n8n-nodes-fieldproxy-ai?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Host',
			name: 'host',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'e.g. yourcompany.fieldproxy.ai',
			description:
				'Your Fieldproxy host name, without https:// or a path. It must end with .fieldproxy.ai. Fieldproxy gives you this when they set up your receiving rule.',
		},
		{
			displayName: 'Webhook Path',
			name: 'webhookPath',
			type: 'string',
			default: '',
			required: true,
			placeholder: 'e.g. /automation/hooks/yourcompany/123',
			description:
				'The path of the Fieldproxy rule that receives jobs, in the form /automation/hooks/&lt;org&gt;/&lt;rule ID&gt;',
		},
		{
			displayName: 'Webhook Key',
			name: 'webhookSecret',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'The secret key of the receiving rule. It is sent in the x-automation-secret header.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'x-automation-secret': '={{$credentials.webhookSecret}}',
			},
		},
	};

	// Sending a test job would create a real job, so the test checks that the host is a
	// reachable Fieldproxy server instead. Fieldproxy checks the key on the first job sent.
	test: ICredentialTestRequest = {
		request: {
			baseURL:
				'={{"https://" + String($credentials.host).trim().toLowerCase().replace(/^https?:\\/\\//, "").replace(/\\/+$/, "")}}',
			url: '/health',
			method: 'GET',
		},
		rules: [
			{
				type: 'responseSuccessBody',
				properties: {
					key: 'status',
					value: 'ok',
					message: 'This host did not answer like a Fieldproxy server. Check the Host.',
				},
			},
		],
	};
}
