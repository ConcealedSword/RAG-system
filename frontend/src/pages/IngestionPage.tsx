import PathRegistration from "../components/PathRegistration";
import ScanConfirmation from "../components/ScanConfirmation";
import DocumentStatusList from "../components/DocumentStatusList";

export default function IngestionPage() {
  return (
    <div className="space-y-4">
      <PathRegistration />
      <ScanConfirmation />
      <DocumentStatusList />
    </div>
  );
}
