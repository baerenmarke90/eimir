
# PlanWishUnlinkResponse

The unchanged Plan and the Wish that is open again.

## Properties

Name | Type
------------ | -------------
`plan` | [PlanDetail](PlanDetail.md)
`wish` | [WishDetail](WishDetail.md)

## Example

```typescript
import type { PlanWishUnlinkResponse } from ''

// TODO: Update the object below with actual values
const example = {
  "plan": null,
  "wish": null,
} satisfies PlanWishUnlinkResponse

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlanWishUnlinkResponse
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


