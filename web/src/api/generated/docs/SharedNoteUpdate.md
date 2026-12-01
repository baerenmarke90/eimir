
# SharedNoteUpdate

Partial text update. Pinning is a separate state, see ``SharedNotePresentation``.

## Properties

Name | Type
------------ | -------------
`blocks` | [Array&lt;NoteBlockWrite&gt;](NoteBlockWrite.md)
`body` | string
`color` | [NoteColor](NoteColor.md)
`tags` | Array&lt;string&gt;
`title` | string

## Example

```typescript
import type { SharedNoteUpdate } from ''

// TODO: Update the object below with actual values
const example = {
  "blocks": null,
  "body": null,
  "color": null,
  "tags": null,
  "title": null,
} satisfies SharedNoteUpdate

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as SharedNoteUpdate
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


