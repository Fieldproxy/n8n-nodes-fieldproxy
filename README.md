# n8n-nodes-fieldproxy-ai

This is an n8n community node. It lets you send jobs to [Fieldproxy](https://www.fieldproxy.ai) from your n8n workflows.

Fieldproxy is AI field service management software: scheduling, dispatch, a mobile app for technicians, quotes and invoices. With this node, any n8n trigger (a web form, an email, a spreadsheet row, a CRM deal, a helpdesk ticket) can create a job on your Fieldproxy dispatch board.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

- [Installation](#installation)
- [Operations](#operations)
- [Credentials](#credentials)
- [Usage](#usage)
- [Example workflows](#example-workflows)
- [Starting a workflow from Fieldproxy](#starting-a-workflow-from-fieldproxy)
- [Compatibility](#compatibility)
- [Resources](#resources)
- [Version history](#version-history)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

In short, on a self-hosted n8n: **Settings > Community Nodes > Install**, enter `n8n-nodes-fieldproxy-ai`, and confirm. The **Fieldproxy** node then shows up in the nodes panel.

## Operations

**Job**

- **Create**: sends a new job to Fieldproxy. Summary is the only field the operation needs. The others are under **Additional Fields** (click **Add Field**), and Extra Fields (JSON) is under **Options**:

| Field | Sent as | Notes |
| --- | --- | --- |
| Summary (required) | `summary` | Short title of the job |
| Additional Fields > Customer Name | `customer_name` | |
| Additional Fields > Customer Email | `customer_email` | |
| Additional Fields > Customer Phone | `customer_phone` | |
| Additional Fields > Address | `address` | Where the work happens |
| Additional Fields > Description | `description` | Full details for the technician |
| Additional Fields > Priority | `priority` | `low`, `medium`, `high` or `urgent` |
| Additional Fields > Job Type | `job_type` | Uses the job type names in your Fieldproxy account |
| Additional Fields > Preferred Date | `preferred_date` | When the customer would like the visit |
| Additional Fields > External ID | `external_id` | ID of the record in the source system, used to avoid duplicate jobs |
| Options > Extra Fields (JSON) | top-level keys | Any other fields your Fieldproxy rule maps, for example `{"site_code": "B12"}` |

The node sends one request per input item. The JSON body looks like this:

```json
{
  "source": "n8n",
  "summary": "Boiler not heating",
  "customer_name": "Nathan Smith",
  "customer_email": "nathan@example.com",
  "customer_phone": "+1 415 555 0100",
  "address": "1 Market St, San Francisco, CA 94105",
  "description": "No hot water since this morning. Side gate code 4521.",
  "priority": "high",
  "job_type": "Repair",
  "preferred_date": "2026-12-09T09:00:00",
  "external_id": "FORM-1042",
  "n8n": {
    "workflow_id": "abc123",
    "workflow_name": "Website form to Fieldproxy",
    "execution_id": "981",
    "sent_at": "2026-12-07T10:15:00.000Z"
  }
}
```

Empty fields are left out. Extra fields never replace the mapped fields, `source` or `n8n`.

The node is also available as a tool for the n8n AI Agent, so an agent can create Fieldproxy jobs.

## Credentials

The node uses a **Fieldproxy Webhook API** credential. Jobs are received by an automation rule in your Fieldproxy account; the rule decides how the job is created (job type, team, customer matching, duplicate handling). Ask Fieldproxy support or your account manager to set up the receiving rule; they will give you three values:

| Credential field | Example | What it is |
| --- | --- | --- |
| Host | `yourcompany.fieldproxy.ai` | Your Fieldproxy host. It must end with `.fieldproxy.ai`. |
| Webhook Path | `/automation/hooks/yourcompany/123` | The path of the receiving rule: `/automation/hooks/<org>/<rule ID>` |
| Webhook Key | (secret) | The rule's secret key. n8n sends it in the `x-automation-secret` header. |

The credential test in n8n checks that the host is a reachable Fieldproxy server (it calls `https://<host>/health`). Sending a real request would create a job, so Fieldproxy checks the webhook path and key the first time the node runs.

### Errors

| What you see | What it means |
| --- | --- |
| Fieldproxy refused the webhook key | The key is wrong, the rule ID in the path is wrong, or the rule is turned off in Fieldproxy (HTTP 401). |
| Fieldproxy could not find that account | The org name in the Webhook Path is not a Fieldproxy account on that host (HTTP 404). |
| Fieldproxy rejected the job data | The rule refused the body (HTTP 400, 413 or 422). Check the mapped fields. |
| Too many requests to Fieldproxy | HTTP 429. Add a Wait node or slow down the trigger. |
| The Fieldproxy credential is not set up correctly | The host does not end with `.fieldproxy.ai`, or the path is not in the `/automation/hooks/<org>/<rule ID>` form. Nothing was sent. |

Turn on the node's **On Error > Continue** setting to keep the workflow running and get `{ "success": false, "error": "..." }` for items that failed.

## Usage

1. Add a trigger, for example **n8n Form Trigger**, **Gmail Trigger** or **Google Sheets Trigger**.
2. Add the **Fieldproxy** node and pick **Create job**.
3. Create a **Fieldproxy Webhook API** credential with the host, path and key from Fieldproxy.
4. Map the fields: drag a value into Summary, then use **Additional Fields > Add Field** for Customer Name, Address and the rest.
5. Run the workflow once with test data. A successful run returns:

```json
{ "success": true, "statusCode": 202, "response": { "...": "..." }, "sent": { "source": "n8n", "...": "..." } }
```

The job appears on your Fieldproxy dispatch board, created by your receiving rule.

## Example workflows

Ready-to-import workflows are in the [`examples`](examples) folder. In n8n, open a new workflow, click **...** > **Import from File**, then pick your Fieldproxy credential on the Fieldproxy node.

- [`form-to-fieldproxy.json`](examples/form-to-fieldproxy.json): an n8n form (name, email, phone, address, problem, urgency) creates a Fieldproxy job.
- [`gmail-to-fieldproxy.json`](examples/gmail-to-fieldproxy.json): each new email with the label `service-request` becomes a job, with the subject as the summary and the message as the description.
- [`sheet-to-fieldproxy.json`](examples/sheet-to-fieldproxy.json): each new row in a Google Sheet becomes a job. The sheet has the columns Summary, Customer, Phone, Address, Details, Priority, Job type and Preferred date; the row number is the external ID.

## Starting a workflow from Fieldproxy

This package has no trigger node: Fieldproxy has no API for n8n to register a webhook automatically. You can still start an n8n workflow from any Fieldproxy event with n8n's built-in **Webhook** node:

1. Add a **Webhook** node. Set **HTTP Method** to `POST` and **Authentication** to **Header Auth**, with a credential whose name is `x-fieldproxy-secret` and whose value is a long random string.
2. Activate the workflow and copy the **Production URL**.
3. In Fieldproxy, add an automation rule with an `http_request` step that posts to that URL. For example, when a job is completed:

```json
{
  "trigger_type": "status_transition",
  "trigger_config": { "table": "jobs", "field": "status", "to": "completed" },
  "action_spec": {
    "steps": [
      {
        "type": "http_request",
        "method": "POST",
        "url": "https://your-n8n.example.com/webhook/your-webhook-id",
        "headers": { "x-fieldproxy-secret": "{{secrets.N8N_WEBHOOK_SECRET}}" },
        "body": { "event": "job.completed", "job_id": "{{trigger.row.id}}", "status": "{{trigger.row.status}}" }
      }
    ]
  }
}
```

Fieldproxy support can set this rule up for you.

## Compatibility

- Built with the `n8n-node` CLI against `n8n-workflow` 3.x (n8n nodes API version 1).
- Tested on n8n 2.x, self-hosted.
- No runtime dependencies.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Fieldproxy n8n integration page](https://www.fieldproxy.ai/integrations/n8n)
- [Fieldproxy](https://www.fieldproxy.ai)
- Support: swaroop@fieldproxy.com

## Version history

- **0.1.4**: the optional job fields moved into an **Additional Fields** collection, so only Summary sits at the top level. The JSON sent to Fieldproxy is unchanged. Workflows built on 0.1.3 or earlier need those fields set again under Additional Fields.
- **0.1.3**: fixes the credential test, which reported a healthy host as failing.
- **0.1.2**: the credential test now calls the Fieldproxy host's health check.
- **0.1.1**: published from GitHub Actions with npm provenance. Same features as 0.1.0.
- **0.1.0**: first release. Fieldproxy node with Job > Create, and the Fieldproxy Webhook API credential.
