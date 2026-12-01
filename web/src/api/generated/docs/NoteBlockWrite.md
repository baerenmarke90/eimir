
# NoteBlockWrite


## Properties

Name | Type
------------ | -------------
`checked` | boolean
`id` | string
`kind` | [NoteBlockKind](NoteBlockKind.md)
`runs` | [Array&lt;NoteRunView&gt;](NoteRunView.md)

## Example

```typescript
import type { NoteBlockWrite } from ''

// TODO: Update the object below with actual values
const example = {
  "checked": null,
  "id": null,
  "kind": null,
  "runs": null,
} satisfies NoteBlockWrite

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as NoteBlockWrite
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


