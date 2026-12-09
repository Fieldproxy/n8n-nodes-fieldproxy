# Changelog

## 0.1.4

- Job > Create: Customer Name, Customer Email, Customer Phone, Address, Description, Priority, Job Type, Preferred Date and External ID moved into an Additional Fields collection (requested in n8n verification review). Summary stays at the top level; Options keeps Extra Fields (JSON).
- The JSON body sent to Fieldproxy is unchanged.
- Breaking for existing workflows: set those fields again under Additional Fields.

## 0.1.3

- Fix: the credential test passed on a healthy host only when it should; it now succeeds on any 2xx answer from /health.

## 0.1.2

- Credential test: checks the host answers like a Fieldproxy server (GET /health), as required by n8n verification.

## 0.1.1

- First release published from GitHub Actions with npm provenance (required for n8n verification). No functional changes from 0.1.0.

## 0.1.0

- First release: Fieldproxy node with the Job > Create operation, and the Fieldproxy Webhook API credential.
