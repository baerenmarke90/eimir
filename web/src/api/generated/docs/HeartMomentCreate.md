
# HeartMomentCreate


## Properties

Name | Type
------------ | -------------
`attachmentId` | string
`attachmentIsSensitive` | boolean
`attachments` | [Array&lt;AttachmentEntry&gt;](AttachmentEntry.md)
`audioSpeakerName` | string
`audioTitle` | string
`emotion` | [HeartEmotion](HeartEmotion.md)
`happenedOn` | Date
`happenedUntil` | Date
`location` | [HeartMomentLocation](HeartMomentLocation.md)
`locations` | [Array&lt;HeartMomentLocation&gt;](HeartMomentLocation.md)
`newPeople` | Array&lt;string&gt;
`personIds` | Array&lt;string&gt;
`placeId` | string
`placeIds` | Array&lt;string&gt;
`selectedCoverAttachmentId` | string
`tags` | Array&lt;string&gt;
`text` | string
`title` | string
`visibility` | [ContentVisibility](ContentVisibility.md)

## Example

```typescript
import type { HeartMomentCreate } from ''

// TODO: Update the object below with actual values
const example = {
  "attachmentId": null,
  "attachmentIsSensitive": null,
  "attachments": null,
  "audioSpeakerName": null,
  "audioTitle": null,
  "emotion": null,
  "happenedOn": null,
  "happenedUntil": null,
  "location": null,
  "locations": null,
  "newPeople": null,
  "personIds": null,
  "placeId": null,
  "placeIds": null,
  "selectedCoverAttachmentId": null,
  "tags": null,
  "text": null,
  "title": null,
  "visibility": null,
} satisfies HeartMomentCreate

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as HeartMomentCreate
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


