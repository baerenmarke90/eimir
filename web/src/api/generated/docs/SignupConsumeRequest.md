
# SignupConsumeRequest


## Properties

Name | Type
------------ | -------------
`acceptedTermsVersion` | string
`claimId` | string
`deviceName` | string
`displayName` | string
`emailClaims` | boolean
`platform` | string
`separateAccount` | boolean
`token` | string

## Example

```typescript
import type { SignupConsumeRequest } from ''

// TODO: Update the object below with actual values
const example = {
  "acceptedTermsVersion": null,
  "claimId": null,
  "deviceName": null,
  "displayName": null,
  "emailClaims": null,
  "platform": null,
  "separateAccount": null,
  "token": null,
} satisfies SignupConsumeRequest

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SignupConsumeRequest
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


