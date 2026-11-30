
# JoinRequest


## Properties

Name | Type
------------ | -------------
`acceptedTermsVersion` | string
`deviceName` | string
`displayName` | string
`email` | string
`platform` | string
`token` | string

## Example

```typescript
import type { JoinRequest } from ''

// TODO: Update the object below with actual values
const example = {
  "acceptedTermsVersion": null,
  "deviceName": null,
  "displayName": null,
  "email": null,
  "platform": null,
  "token": null,
} satisfies JoinRequest

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as JoinRequest
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


