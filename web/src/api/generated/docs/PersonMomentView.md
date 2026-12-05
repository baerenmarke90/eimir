
# PersonMomentView


## Properties

Name | Type
------------ | -------------
`id` | string
`kind` | string
`occurredOn` | Date
`photo` | [PersonMomentPhoto](PersonMomentPhoto.md)
`title` | string

## Example

```typescript
import type { PersonMomentView } from ''

// TODO: Update the object below with actual values
const example = {
  "id": null,
  "kind": null,
  "occurredOn": null,
  "photo": null,
  "title": null,
} satisfies PersonMomentView

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PersonMomentView
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


