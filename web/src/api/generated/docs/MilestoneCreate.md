
# MilestoneCreate


## Properties

Name | Type
------------ | -------------
`attachments` | [Array&lt;AttachmentEntry&gt;](AttachmentEntry.md)
`audioSpeakerName` | string
`audioTitle` | string
`body` | string
`happenedOn` | Date
`happenedUntil` | Date
`newPeople` | Array&lt;string&gt;
`personIds` | Array&lt;string&gt;
`placeIds` | Array&lt;string&gt;
`selectedCoverAttachmentId` | string
`tags` | Array&lt;string&gt;
`title` | string

## Example

```typescript
import type { MilestoneCreate } from ''

// TODO: Update the object below with actual values
const example = {
  "attachments": null,
  "audioSpeakerName": null,
  "audioTitle": null,
  "body": null,
  "happenedOn": null,
  "happenedUntil": null,
  "newPeople": null,
  "personIds": null,
  "placeIds": null,
  "selectedCoverAttachmentId": null,
  "tags": null,
  "title": null,
} satisfies MilestoneCreate

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as MilestoneCreate
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


