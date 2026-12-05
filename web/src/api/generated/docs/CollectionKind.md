
# CollectionKind

Presentation variant of a Collection, fixed when it is created (#1808).  Only ``SHOPPING`` changes what a list can do. ``TODO`` and ``PACKING`` say how the list is presented; in every other respect they are generic lists.

## Properties

Name | Type
------------ | -------------

## Example

```typescript
import type { CollectionKind } from ''

// TODO: Update the object below with actual values
const example = {
} satisfies CollectionKind

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as CollectionKind
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


