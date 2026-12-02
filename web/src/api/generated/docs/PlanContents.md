
# PlanContents

How much of its own content a Plan carries; deleting it deletes this.

## Properties

Name | Type
------------ | -------------
`comments` | number
`files` | number
`photos` | number

## Example

```typescript
import type { PlanContents } from ''

// TODO: Update the object below with actual values
const example = {
  "comments": null,
  "files": null,
  "photos": null,
} satisfies PlanContents

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as PlanContents
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


