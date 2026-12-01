
# SharedNoteCreate


## Properties

Name | Type
------------ | -------------
`blocks` | [Array&lt;NoteBlockWrite&gt;](NoteBlockWrite.md)
`body` | string
`color` | [NoteColor](NoteColor.md)
`pinned` | boolean
`tags` | Array&lt;string&gt;
`title` | string

## Example

```typescript
import type { SharedNoteCreate } from ''

// TODO: Update the object below with actual values
const example = {
  "blocks": null,
  "body": null,
  "color": null,
  "pinned": null,
  "tags": null,
  "title": null,
} satisfies SharedNoteCreate

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SharedNoteCreate
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


