// All geometry stays in this tab. No network or file system calls.
importScripts('geometry.js');
onmessage = ({data}) => {
  try {
    const result = data.op === 'parse' ? Geo.parse(data.input) : Geo.reduce(data.input, data.ratio);
    postMessage({result});
  } catch (error) { postMessage({error:error.message}); }
};
