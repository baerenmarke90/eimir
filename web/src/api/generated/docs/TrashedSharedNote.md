
# TrashedSharedNote

Enough to recognise a deleted note; its text stays out until it is back.

## Properties

Name | Type
------------ | -------------
`deletedAt` | Date
`id` | string
`purgeAt` | Date
`title` | string

## Example

```typescript
import type { TrashedSharedNote } from ''

// TODO: Update the object below with actual values
const example = {
  "deletedAt": null,
  "id": null,
  "purgeAt": null,
  "title": null,
} satisfies TrashedSharedNote

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as TrashedSharedNote
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


