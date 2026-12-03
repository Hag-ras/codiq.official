import { TrackLanding, trackMetadata, type TrackProps } from '@/components/track-landing';

export const generateMetadata = (props: TrackProps) => trackMetadata(props, 'en');
export default TrackLanding;
