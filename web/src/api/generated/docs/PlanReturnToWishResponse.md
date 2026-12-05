
# PlanReturnToWishResponse


## Properties

Name | Type
------------ | -------------
`removedPlanId` | string
`restingPlanVersion` | number
`wish` | [WishDetail](WishDetail.md)

## Example

```typescript
import type { PlanReturnToWishResponse } from ''

// TODO: Update the object below with actual values
const example = {
  "removedPlanId": null,
  "restingPlanVersion": null,
  "wish": null,
} satisfies PlanReturnToWishResponse

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlanReturnToWishResponse
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


