
# PlanWishLink

Link one existing open Wish without replacing either resource\'s content.

## Properties

Name | Type
------------ | -------------
`restingPlan` | [RestingPlanDecision](RestingPlanDecision.md)
`wishId` | string
`wishVersion` | number

## Example

```typescript
import type { PlanWishLink } from ''

// TODO: Update the object below with actual values
const example = {
  "restingPlan": null,
  "wishId": null,
  "wishVersion": null,
} satisfies PlanWishLink

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlanWishLink
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


