import { Stack, StackProps, Duration, RemovalPolicy, CfnOutput } from "aws-cdk-lib";
import { Construct } from "constructs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as acm from "aws-cdk-lib/aws-certificatemanager";


// Wildcard cert for *.ruralinnovation.us in us-east-1 (the region CloudFront
// requires). Same certificate as cori.data's CoriDataVendCredentials stack.
const CERTIFICATE_ARN =
  "arn:aws:acm:us-east-1:312512371189:certificate/de6d1dc8-71f0-473e-83bf-a522d8eea219";

// next.config.mjs uses `output: "export"` with `trailingSlash: true`, so every
// page is <path>/index.html and links point at <path>/. S3 behind an origin
// access control has no index documents, so this viewer-request function maps
// directory URLs to their index.html, and redirects extensionless paths to
// the trailing-slash URL (what GitHub Pages did).
const INDEX_REWRITE_FUNCTION = `
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri.endsWith("/")) {
    request.uri = uri + "index.html";
    return request;
  }
  var last = uri.substring(uri.lastIndexOf("/") + 1);
  if (last.indexOf(".") === -1) {
    var qs = Object.keys(request.querystring).map(function (k) {
      var v = request.querystring[k];
      return v.value ? k + "=" + v.value : k;
    }).join("&");
    return {
      statusCode: 301,
      statusDescription: "Moved Permanently",
      headers: { location: { value: uri + "/" + (qs ? "?" + qs : "") } },
    };
  }
  return request;
}
`;

export interface DataverseSiteStackProps extends StackProps {
  /**
   * e.g. dataverse.ruralinnovation.us; must be covered by the wildcard certificate.
   * Omit to serve the site only at its *.cloudfront.net address (sandbox).
   */
  domainName?: string;
}

export class DataverseSiteStack extends Stack {
  constructor(scope: Construct, id: string, props: DataverseSiteStackProps) {
    super(scope, id, props);
    const DOMAIN_NAME = props.domainName;

    // Private: nothing reads it except CloudFront through the origin access
    // control. Holds only the built site (out/), never the source content.
    const siteBucket = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      // The build is reproducible from the repo and S3 content, but keep the
      // bucket if the stack is ever torn down by mistake.
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const indexRewrite = new cloudfront.Function(this, "IndexRewrite", {
      code: cloudfront.FunctionCode.fromInline(INDEX_REWRITE_FUNCTION),
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      comment: "Map trailing-slash URLs to index.html (Next.js static export)",
    });

    const distribution = new cloudfront.Distribution(this, "SiteDistribution", {
      comment: DOMAIN_NAME ?? "Rural Dataverse (no custom domain)",
      ...(DOMAIN_NAME
        ? {
            domainNames: [DOMAIN_NAME],
            certificate: acm.Certificate.fromCertificateArn(this, "WildcardCertificate", CERTIFICATE_ARN),
          }
        : {}),
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultRootObject: "index.html",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        compress: true,
        functionAssociations: [
          { function: indexRewrite, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
      // Missing objects come back from S3 as 403 (no ListBucket for CloudFront).
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 404,
        responsePagePath: "/404.html",
        ttl: Duration.minutes(5),
      })),
    });

    new CfnOutput(this, "SiteBucketName", { value: siteBucket.bucketName });
    new CfnOutput(this, "DistributionId", { value: distribution.distributionId });
    new CfnOutput(this, "SiteUrl", {
      value: `https://${DOMAIN_NAME ?? distribution.distributionDomainName}/`,
    });
    if (DOMAIN_NAME) {
      new CfnOutput(this, "CnameTarget", {
        description: `At Hover, point the CNAME for ${DOMAIN_NAME} at this value`,
        value: distribution.distributionDomainName,
      });
    }
  }
}
