
# HeartMomentDetail


## Properties

Name | Type
------------ | -------------
`attachment` | [AttachmentSummary](AttachmentSummary.md)
`attachments` | [Array&lt;OrderedAttachmentSummary&gt;](OrderedAttachmentSummary.md)
`audioSpeakerName` | string
`audioTitle` | string
`author` | [AuthorSummary](AuthorSummary.md)
`authorId` | string
`capabilities` | [ResourceCapabilities](ResourceCapabilities.md)
`createdAt` | Date
`emotion` | [HeartEmotion](HeartEmotion.md)
`happenedOn` | Date
`happenedUntil` | Date
`id` | string
`location` | [HeartMomentLocation](HeartMomentLocation.md)
`locations` | [Array&lt;HeartMomentLocation&gt;](HeartMomentLocation.md)
`personIds` | Array&lt;string&gt;
`placeIds` | Array&lt;string&gt;
`selectedCoverAttachmentId` | string
`spaceId` | string
`tags` | Array&lt;string&gt;
`text` | string
`title` | string
`updatedAt` | Date
`version` | number
`visibility` | [ContentVisibility](ContentVisibility.md)

## Example

```typescript
import type { HeartMomentDetail } from ''

// TODO: Update the object below with actual values
const example = {
  "attachment": null,
  "attachments": null,
  "audioSpeakerName": null,
  "audioTitle": null,
  "author": null,
  "authorId": null,
  "capabilities": null,
  "createdAt": null,
  "emotion": null,
  "happenedOn": null,
  "happenedUntil": null,
  "id": null,
  "location": null,
  "locations": null,
  "personIds": null,
  "placeIds": null,
  "selectedCoverAttachmentId": null,
  "spaceId": null,
  "tags": null,
  "text": null,
  "title": null,
  "updatedAt": null,
  "version": null,
  "visibility": null,
} satisfies HeartMomentDetail

console.log(example)

// Convert the instance to a JSON string
const exampleJSON: string = JSON.stringify(example)
console.log(exampleJSON)

// Parse the JSON string back to an object
const exampleParsed = JSON.parse(exampleJSON) as HeartMomentDetail
console.log(exampleParsed)
```

[[Back to top]](#) [[Back to API list]](../README.md#api-endpoints) [[Back to Model list]](../README.md#models) [[Back to README]](../README.md)


