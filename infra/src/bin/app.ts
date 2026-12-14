#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";
import { DataverseSiteStack } from "../lib/dataverse-site-stack";

const app = new cdk.App();

// One site per cori.agent backend environment, each signing users in against
// that environment's Cognito pool and agent. Choose with `-c env=<name>`.
// undefined = no custom domain: the site is served at its *.cloudfront.net address.
const SITES: Record<string, string | undefined> = {
  development: "dataverse.ruralinnovation.us",
  sandbox: undefined,
};
const env = app.node.tryGetContext("env") ?? "development";
if (!(env in SITES)) throw new Error(`Unknown env "${env}"; use one of: ${Object.keys(SITES).join(", ")}`);
const domainName = SITES[env];

new DataverseSiteStack(app, `CoriDataverseSite-${env}`, {
  domainName,
  // Pinned, like cori.data's CoriDataVendCredentials: the certificate ARN and
  // ruralinnovation.us domain exist only in this account and region.
  env: { account: "312512371189", region: "us-east-1" },
  description:
    `Rural Dataverse static site (${domainName ?? "CloudFront domain"}, cori.agent ${env} backend): private S3 bucket behind CloudFront. Deployed from a Mac only.`,
});
