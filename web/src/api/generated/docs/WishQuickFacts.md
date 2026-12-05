
# WishQuickFacts

Optional quick facts of a Wish (#2593). Each one is optional; an absent or null fact means \"not known yet\". Clients match them against the guided questions; the server never filters by them.

## Properties

Name | Type
------------ | -------------
`cost` | [WishCost](WishCost.md)
`duration` | [WishDuration](WishDuration.md)
`place` | [WishPlace](WishPlace.md)

## Example

```typescript
import type { WishQuickFacts } from ''

// TODO: Update the object below with actual values
const example = {
  "cost": null,
  "duration": null,
  "place": null,
} satisfies WishQuickFacts

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as WishQuickFacts
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


